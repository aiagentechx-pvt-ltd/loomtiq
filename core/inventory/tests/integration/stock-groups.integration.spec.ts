import { uuidv7 } from '@loomtiq/db';
import { addDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import {
  readStock,
  readStockGroups,
  receiveStockCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { readInScope } from '../../application/read-deps';
import { groupStock } from '../../infra/stock-group-queries';
import { internStockKey } from '../../infra/stock-key-repository';
import { findOrCreateLots } from '../../infra/lot-repository';
import { balance } from '../../infra/schema';
import {
  branchId,
  clerk,
  ports as writePorts,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReadPorts, stockReaderOf } from './stock-read-fixture';
import { availableOwnKey, writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);
const ports = stockReadPorts();

async function seedLot(itemId: string, code: string): Promise<string> {
  const stored = await asUser(database, clerk(), (tx) =>
    findOrCreateLots(tx, writeStamp(clerk()), [
      {
        itemId,
        code,
        originPartyId: null,
        originLotCode: null,
        manufactureDate: null,
        expiryDate: null,
        expirySource: null,
        retestDate: null,
      },
    ]),
  );
  const lotId = stored.get(itemId)?.get(code)?.id;
  if (lotId === undefined) {
    throw new Error(`lot ${code} was not stored`);
  }
  return lotId;
}

async function seedStock(input: {
  itemId: string;
  locationId: string;
  onHand: string;
  lotId?: string;
  status?: string;
  statusReason?: string | null;
}) {
  await asUser(database, clerk(), async (tx) => {
    const dimensions = {
      ...availableOwnKey({
        branchId: branchId(),
        itemId: input.itemId,
        locationId: input.locationId,
        status: input.status,
        statusReason: input.statusReason,
      }),
      lotId: input.lotId ?? null,
    };
    const stored = await internStockKey(tx, writeStamp(clerk()), dimensions);
    await tx.insert(balance).values({
      ...stampInsert(writeStamp(clerk())),
      branchId: branchId(),
      stockKeyId: stored.id,
      qtyBase: input.onHand,
    });
  });
}

function readGroups(query: unknown) {
  return readStockGroups(stockReaderOf(database, clerk()), ports, query);
}

async function receiveStock(input: {
  itemId: string;
  locationId: string;
  onHand: string;
  lotCode?: string;
}) {
  await runCommand(receiveStockCommand({ branchId: branchId(), ports: writePorts }), {
    commandId: uuidv7(),
    businessDate: '2026-12-01',
    sourceDocument: null,
    lines: [
      {
        itemId: input.itemId,
        variantId: null,
        quantity: { value: input.onHand, unit: 'MTR' },
        toLocationId: input.locationId,
        ...(input.lotCode === undefined ? {} : { lot: { code: input.lotCode } }),
      },
    ],
  });
}

describe('stock groups', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1833 TC1 adds up exactly', async () => {
    const itemId = await seedItem({ unit: 'MTR' });
    const binA = await seedLocation('storage');
    const binB = await seedLocation('storage');
    await receiveStock({ itemId, locationId: binA, onHand: '4' });
    await runCommand(setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId,
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
    });
    const lotId = await seedLot(itemId, 'L-1');
    await receiveStock({ itemId, locationId: binA, lotCode: 'L-1', onHand: '1.5' });
    await receiveStock({ itemId, locationId: binB, lotCode: 'L-1', onHand: '2.25' });

    const byItemLot = await readGroups({ groupBy: 'item_lot', pageSize: 50 });
    const byPlace = await readGroups({ groupBy: 'place', pageSize: 50 });

    const lotGroup = byItemLot.rows.find(
      (row) => row.groupBy === 'item_lot' && row.lot?.id === lotId,
    );
    const plainGroup = byItemLot.rows.find(
      (row) => row.groupBy === 'item_lot' && row.item.id === itemId && row.lot === null,
    );
    expect(lotGroup?.quantities).toEqual([{ value: '3.75', unit: 'MTR' }]);
    expect(plainGroup?.quantities).toEqual([{ value: '4', unit: 'MTR' }]);
    expect(lotGroup?.stockLineCount).toBe(2);
    expect(plainGroup?.stockLineCount).toBe(1);

    const placeA = byPlace.rows.find((row) => row.groupBy === 'place' && row.location.id === binA);
    const placeB = byPlace.rows.find((row) => row.groupBy === 'place' && row.location.id === binB);
    expect(placeA?.quantities).toEqual([{ value: '5.5', unit: 'MTR' }]);
    expect(placeB?.quantities).toEqual([{ value: '2.25', unit: 'MTR' }]);
    expect(placeA?.stockLineCount).toBe(2);
    expect(placeB?.stockLineCount).toBe(1);

    const zeroBin = await seedLocation('storage');
    const negativeBin = await seedLocation('storage');
    await seedStock({ itemId, locationId: zeroBin, onHand: '0' });
    await seedStock({ itemId, locationId: negativeBin, onHand: '-1' });

    const lines = await readStock(stockReaderOf(database, clerk()), ports, {
      itemId,
      pageSize: 50,
    });
    const fromLines = new Map<string, string>();
    for (const line of lines.rows) {
      const groupId = line.lot?.id ?? 'none';
      const previous = fromLines.get(groupId) ?? '0';
      fromLines.set(groupId, plainString(parseDecimal(addDecimal(previous, line.quantity.value))));
    }
    const groupedAgain = await readGroups({ groupBy: 'item_lot', itemId, pageSize: 50 });
    for (const row of groupedAgain.rows) {
      if (row.groupBy !== 'item_lot') {
        continue;
      }
      expect(row.quantities[0]?.value).toBe(fromLines.get(row.lot?.id ?? 'none'));
    }
    expect(groupedAgain.rows).toHaveLength(2);
    expect(lines.rows.some((line) => line.location.id === zeroBin)).toBe(false);
    expect(lines.rows.some((line) => line.location.id === negativeBin)).toBe(false);
  });

  it('#1833 TC2 keeps units of measure apart', async () => {
    const metres = await seedItem({ unit: 'MTR' });
    const pieces = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage');
    await seedStock({ itemId: metres, locationId: bin, onHand: '12.5' });
    await seedStock({ itemId: pieces, locationId: bin, onHand: '4' });

    const page = await readGroups({ groupBy: 'place', pageSize: 50 });
    const group = page.rows.find((row) => row.groupBy === 'place' && row.location.id === bin);
    expect(group?.quantities).toEqual([
      { value: '12.5', unit: 'MTR' },
      { value: '4', unit: 'NAR' },
    ]);
  });

  it('#1833 TC3 pages the groups', async () => {
    const heldItem = await seedItem({ unit: 'MTR' });
    const heldBin = await seedLocation('storage');
    await seedStock({
      itemId: heldItem,
      locationId: heldBin,
      onHand: '9',
      status: 'quality_hold',
      statusReason: 'awaiting_qc',
    });
    for (let index = 0; index < 60; index += 1) {
      const itemId = await seedItem({ unit: 'MTR' });
      const locationId = await seedLocation('storage');
      await seedStock({ itemId, locationId, onHand: '1' });
    }

    const first = await readGroups({ groupBy: 'item_lot', stateKey: 'available', pageSize: 50 });
    const second = await readGroups({
      groupBy: 'item_lot',
      stateKey: 'available',
      pageSize: 50,
      pageToken: first.nextPageToken,
    });
    const ids = [...first.rows, ...second.rows].map((row) =>
      row.groupBy === 'item_lot' ? row.item.id : row.location.id,
    );

    expect(first.rows).toHaveLength(50);
    expect(second.rows).toHaveLength(10);
    expect(second.nextPageToken).toBeNull();
    expect(new Set(ids).size).toBe(60);
    expect(ids).not.toContain(heldItem);
  });

  it('#1833 TC3 pages a lot group and a no-lot group of one item', async () => {
    const itemId = await seedItem({ unit: 'MTR' });
    const lotId = await seedLot(itemId, 'L-1');
    const lotBin = await seedLocation('storage');
    const plainBin = await seedLocation('storage');
    await seedStock({ itemId, locationId: lotBin, lotId, onHand: '2' });
    await seedStock({ itemId, locationId: plainBin, onHand: '3' });

    const first = await readGroups({ groupBy: 'item_lot', itemId, pageSize: 1 });
    const second = await readGroups({
      groupBy: 'item_lot',
      itemId,
      pageSize: 1,
      pageToken: first.nextPageToken,
    });
    const lots = [...first.rows, ...second.rows].map((row) =>
      row.groupBy === 'item_lot' ? (row.lot?.id ?? null) : row.location.id,
    );

    expect(first.rows).toHaveLength(1);
    expect(second.rows).toHaveLength(1);
    expect(second.nextPageToken).toBeNull();
    expect(lots).toEqual([null, lotId]);
  });

  it('#1833 TC4 groups in one statement', async () => {
    const itemId = await seedItem({ unit: 'MTR' });
    const locationId = await seedLocation('storage');
    await seedStock({ itemId, locationId, onHand: '1' });
    const counting = countingReaderOf(database, clerk());
    try {
      await readInScope(counting.reader, () => Promise.resolve());
      const scopeBefore = counting.statements();
      await readInScope(counting.reader, () => Promise.resolve());
      const scopeStatements = counting.statements() - scopeBefore;
      const grouped = await readInScope(counting.reader, (tx) =>
        groupStock(tx, { groupBy: 'place' }),
      );
      const beforeUnits = counting.statements();
      await readInScope(counting.reader, (tx) => ports.unitCodes(tx, [grouped[0]?.baseUnitId ?? '']));
      const unitStatements = counting.statements() - beforeUnits - scopeStatements;
      const before = counting.statements();
      await readStockGroups(counting.reader, ports, { groupBy: 'place', pageSize: 50 });
      expect(counting.statements() - before - scopeStatements - unitStatements).toBe(1);
      const beforeLot = counting.statements();
      await readStockGroups(counting.reader, ports, { groupBy: 'item_lot', pageSize: 50 });
      expect(counting.statements() - beforeLot - scopeStatements - unitStatements).toBe(1);
    } finally {
      await counting.end();
    }
  });
});
