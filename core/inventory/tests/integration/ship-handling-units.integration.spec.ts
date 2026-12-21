import { eq, inArray } from 'drizzle-orm';
import {
  handlingUnitErrors,
  inventoryCommandErrors,
  inventoryCommandLimits,
  stockCountErrors,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { scrapCommand, setInspectionRequiredCommand, shipHandlingUnitsCommand } from '../../index';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { balance, location, movement, movementLine, stockKey } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  DAY,
  factoryAt,
  nar,
  pallet,
  receiveAt,
  refusalMatcher,
  unitItem,
  unitReads,
  type Parent,
} from './handling-unit-fixtures';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  countRows,
  runCommand,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { insertStockCount } from './stock-count-fixture';

const LARGE_SHIP_TIMEOUT_MS = 180_000;
const linesMax = inventoryCommandLimits.linesMax;

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit, parentUpdatesOf } = unitReads(database);

interface UnitLine {
  handlingUnitId: string;
}

/** Receives 10 of an item into a unit, maybe on a pallet, and returns the stock key. */
async function receiveInto(
  stock: { itemId: string; placeId: string },
  unit: { code: string; parent?: Parent; typeKey?: string },
  branch: 0 | 1 = 0,
): Promise<string> {
  const { data: received } = await receiveAt(branch, [
    {
      itemId: stock.itemId,
      variantId: null,
      quantity: nar('10'),
      toLocationId: stock.placeId,
      handlingUnit: {
        code: unit.code,
        typeKey: unit.typeKey ?? 'type_box',
        parent: unit.parent ?? null,
      },
    },
  ]);
  const [line] = received.lines;
  if (line === undefined) {
    throw new Error(`The receipt into ${unit.code} returned no line.`);
  }
  return line.toStockKeyId;
}

function dispatchDocument() {
  return { type: 'dispatch', id: uuidv7(), code: 'DSP-00001' };
}

function ship(lines: UnitLine[], options: { commandId?: string; branch?: 0 | 1 } = {}) {
  return runCommand(shipHandlingUnitsCommand(factoryAt(options.branch)), {
    commandId: options.commandId ?? uuidv7(),
    businessDate: DAY,
    sourceDocument: dispatchDocument(),
    lines,
  });
}

const theRow = <Row>(rows: readonly Row[], named: string): Row => {
  const [row] = rows;
  if (row === undefined) {
    throw new Error(`No ${named} is stored.`);
  }
  return row;
};

const movementRow = async (movementId: string) =>
  theRow(
    await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, movementId)),
    ),
    `movement ${movementId}`,
  );

const placeTypeOfKey = async (stockKeyId: string) => {
  const key = theRow(
    await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.id, stockKeyId)),
    ),
    `stock key ${stockKeyId}`,
  );
  const place = theRow(
    await asUser(database, clerk(), (tx) =>
      tx.select().from(location).where(eq(location.id, key.locationId)),
    ),
    `place ${key.locationId}`,
  );
  return place.locationType;
};

/** What the unit still holds: the on-hand of every key that carries it. */
async function onHandInUnit(unitId: string): Promise<string[]> {
  return asUser(database, clerk(), async (tx) => {
    const keys = await tx
      .select({ id: stockKey.id })
      .from(stockKey)
      .where(eq(stockKey.handlingUnitId, unitId));
    const rows = await tx
      .select({ qty: balance.qtyBase })
      .from(balance)
      .where(
        inArray(
          balance.stockKeyId,
          keys.map((key) => key.id),
        ),
      );
    return rows.map((row) => row.qty);
  });
}

async function snapshot() {
  const parents = await asUser(database, clerk(), (tx) =>
    tx
      .select({ code: handlingUnit.code, parent: handlingUnit.parentHandlingUnitId })
      .from(handlingUnit),
  );
  const balances = await asUser(database, clerk(), (tx) => tx.select().from(balance));
  const audits = await asUser(database, clerk(), (tx) => tx.select().from(auditEntryProbe));
  return {
    parents: parents.map((row) => `${row.code}:${row.parent}`).sort(),
    balances: balances.map((row) => `${row.stockKeyId}:${row.qtyBase}:${row.reservedBase}`).sort(),
    audits: audits.length,
    movements: await countRows(movement),
    lines: await countRows(movementLine),
    keys: await countRows(stockKey),
  };
}

describe('ship whole handling units', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('FGD-T19 TC1 ships a unit holding two keys as one ship movement of each key whole on-hand', async () => {
    const bay = await seedLocation('storage');
    const firstKey = await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'C1' });
    const secondKey = await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'C1' });
    const unit = await storedUnit('C1');

    const { data: shipped } = await ship([{ handlingUnitId: unit.id }]);

    expect(await movementRow(shipped.movementId)).toMatchObject({
      movementType: 'ship',
      sourceDocumentType: 'dispatch',
      sourceDocumentCode: 'DSP-00001',
    });
    expect(shipped.lines).toHaveLength(2);
    expect(shipped.lines.map((line) => line.fromStockKeyId).sort()).toEqual(
      [firstKey, secondKey].sort(),
    );
    const stored = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(movementLine)
        .where(eq(movementLine.movementId, shipped.movementId))
        .orderBy(movementLine.lineNumber),
    );
    expect(stored.map((line) => line.baseQuantity)).toEqual(['10.000000', '10.000000']);
    for (const line of shipped.lines) {
      expect(line.handlingUnitId).toBe(unit.id);
      expect(await placeTypeOfKey(line.toStockKeyId)).toBe('customer');
      expect(await balanceOf(line.fromStockKeyId)).toBe('0.000000');
    }
    expect(new Set(await onHandInUnit(unit.id))).toEqual(new Set(['0.000000']));
  });

  it('FGD-T19 TC2 ships every unit nested in a pallet and refuses a unit named with its own pallet', async () => {
    const bay = await seedLocation('storage');
    const keys: string[] = [];
    for (const code of ['B1', 'B2', 'B3']) {
      keys.push(
        await receiveInto(
          { itemId: await unitItem(), placeId: bay },
          { code, parent: pallet('P1') },
        ),
      );
    }
    const palletRow = await storedUnit('P1');
    const nestedRow = await storedUnit('B1');
    const before = await snapshot();

    await expect(
      ship([{ handlingUnitId: palletRow.id }, { handlingUnitId: nestedRow.id }]),
    ).rejects.toMatchObject(
      refusalMatcher({
        field: 'lines.1.handlingUnitId',
        refusal: undefined,
        message: 'It already moves with the unit it sits in.',
      }),
    );
    expect(await snapshot()).toEqual(before);

    const { data: shipped } = await ship([{ handlingUnitId: palletRow.id }]);

    expect(shipped.lines.map((line) => line.fromStockKeyId).sort()).toEqual([...keys].sort());
    for (const key of keys) {
      expect(await balanceOf(key)).toBe('0.000000');
    }
    for (const line of shipped.lines) {
      expect(await placeTypeOfKey(line.toStockKeyId)).toBe('customer');
    }
  });

  it('FGD-T19 TC3 ships a unit named alone off its pallet, which no longer parents it, with one audited unit update', async () => {
    const bay = await seedLocation('storage');
    const shippedKey = await receiveInto(
      { itemId: await unitItem(), placeId: bay },
      { code: 'B1', parent: pallet('P1') },
    );
    const stayingKey = await receiveInto(
      { itemId: await unitItem(), placeId: bay },
      { code: 'B2', parent: pallet('P1') },
    );
    const palletRow = await storedUnit('P1');
    const box = await storedUnit('B1');

    const { data: shipped } = await ship([{ handlingUnitId: box.id }]);

    expect(shipped.lines).toHaveLength(1);
    expect(shipped.lines[0]).toMatchObject({ handlingUnitId: box.id, fromStockKeyId: shippedKey });
    expect(await balanceOf(shippedKey)).toBe('0.000000');
    expect(await balanceOf(stayingKey)).toBe('10.000000');
    const leftParent = await storedUnit('B1');
    expect(leftParent.parentHandlingUnitId).toBeNull();
    expect(leftParent.version).toBe(box.version + 1);
    expect(leftParent.branchId).toBe(branchId());
    expect((await storedUnit('B2')).parentHandlingUnitId).toBe(palletRow.id);
    const parentAudits = await parentUpdatesOf(box.id);
    expect(parentAudits).toHaveLength(1);
    expect(parentAudits[0]).toEqual({ before: palletRow.id, after: null });
  });

  interface RefusalSetup {
    readonly unitId: (code: string) => Promise<string>;
  }

  async function refusalSetup(): Promise<RefusalSetup> {
    const bay = await seedLocation('storage');
    const dock = await seedLocation('receiving');
    const frozenBay = await seedLocation('storage');
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'X1' }, 0);
    await receiveInto(
      { itemId: await unitItem(), placeId: await seedLocation('storage', 1) },
      {
        code: 'Y1',
      },
      1,
    );
    const emptiedKey = await receiveInto(
      { itemId: await unitItem(), placeId: bay },
      { code: 'E1' },
    );
    await runCommand(scrapCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      reasonCode: 'write_off',
      lines: [{ stockKeyId: emptiedKey, quantity: nar('10') }],
    });
    const heldItem = await unitItem();
    await runCommand(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId: heldItem,
      inspectionRequired: true,
    });
    await receiveInto({ itemId: heldItem, placeId: bay }, { code: 'H1' });
    await receiveInto({ itemId: await unitItem(), placeId: dock }, { code: 'R1' });
    const reservedKey = await receiveInto(
      { itemId: await unitItem(), placeId: bay },
      { code: 'V1' },
    );
    await asUser(database, clerk(), (tx) =>
      tx.update(balance).set({ reservedBase: '4' }).where(eq(balance.stockKeyId, reservedKey)),
    );
    await receiveInto({ itemId: await unitItem(), placeId: frozenBay }, { code: 'F1' });
    await insertStockCount(database, { locationIds: [frozenBay] });
    return { unitId: async (code) => (await storedUnit(code)).id };
  }

  it.each([
    {
      name: 'an empty unit',
      code: 'E1',
      field: 'lines.0.handlingUnitId',
      refusal: undefined,
      message: 'An empty unit has no place.',
    },
    {
      name: 'a unit of another branch',
      code: 'Y1',
      field: 'lines.0.handlingUnitId',
      refusal: handlingUnitErrors.notHere.code,
    },
    {
      name: 'a key in quality hold',
      code: 'H1',
      field: 'lines.0.stockKeyId',
      refusal: undefined,
      message: 'status_not_allowed (quality_hold)',
    },
    {
      name: 'a place that is not storage or staging',
      code: 'R1',
      field: 'lines.0.stockKeyId',
      refusal: inventoryCommandErrors.routeNotAllowed.code,
    },
    {
      name: 'a partly reserved key',
      code: 'V1',
      field: 'lines.0.quantity',
      refusal: inventoryCommandErrors.insufficientStock.code,
      message: 'has 6 unreserved',
    },
    {
      name: 'a place frozen by a count',
      code: 'F1',
      field: 'lines.0.stockKeyId',
      refusal: stockCountErrors.stockFrozen.code,
    },
  ])('FGD-T19 TC4 refuses $name and stores nothing', async (refused) => {
    const setup = await refusalSetup();
    const unitId = await setup.unitId(refused.code);
    const before = await snapshot();

    // A shippable unit is named second: the refusal must undo nothing, because nothing was posted.
    const goodUnitId = await setup.unitId('X1');

    await expect(
      ship([{ handlingUnitId: unitId }, { handlingUnitId: goodUnitId }]),
    ).rejects.toMatchObject(refusalMatcher(refused));
    expect(await snapshot()).toEqual(before);
  });

  it(
    'FGD-T19 TC4 refuses units holding more keys than one movement takes',
    async () => {
      const itemId = await unitItem(true);
      const bay = await seedLocation('storage');
      const keyCounts = [
        { code: 'L1', keys: 251 },
        { code: 'L2', keys: linesMax - 250 },
      ];
      for (const { code, keys } of keyCounts) {
        const receiptLines = Array.from({ length: keys }, (_, index) => ({
          itemId,
          variantId: null,
          quantity: nar('1'),
          toLocationId: bay,
          handlingUnit: { code, typeKey: 'type_carton', parent: null },
          lot: { code: `${code}-${index + 1}` },
        }));
        await receiveAt(0, receiptLines);
      }
      const before = await snapshot();

      await expect(
        ship([
          { handlingUnitId: (await storedUnit('L1')).id },
          { handlingUnitId: (await storedUnit('L2')).id },
        ]),
      ).rejects.toMatchObject({
        refusalCode: handlingUnitErrors.tooLarge.code,
        fields: [
          { field: 'lines', message: expect.stringContaining(`${linesMax + 1} > ${linesMax}`) },
        ],
      });
      expect(await snapshot()).toEqual(before);
    },
    LARGE_SHIP_TIMEOUT_MS,
  );

  it('FGD-T19 TC5 replays a shipment, refuses a changed body, and refuses without permission or outside the branch', async () => {
    const bay = await seedLocation('storage');
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'B1' });
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'B2' });
    const first = await storedUnit('B1');
    const second = await storedUnit('B2');
    const commandId = uuidv7();
    const document = dispatchDocument();
    const body = {
      commandId,
      businessDate: DAY,
      sourceDocument: document,
      lines: [{ handlingUnitId: first.id }],
    };
    const command = shipHandlingUnitsCommand(factoryAt());

    const stored = await runCommand(command, body);
    const afterFirst = await snapshot();
    const replayed = await runCommand(command, body);

    expect(replayed.data).toEqual(stored.data);
    expect(await snapshot()).toEqual(afterFirst);
    await expect(
      runCommand(command, { ...body, lines: [{ handlingUnitId: second.id }] }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });

    const next = { ...body, commandId: uuidv7(), lines: [{ handlingUnitId: second.id }] };
    await expect(runCommand(command, next, new Set())).rejects.toMatchObject({ code: 'AUTH-005' });
    const otherBranchUser = tenantBranchUser(homeTenant(database), 1);
    await expect(
      executeCommand(await callerOf(otherBranchUser), command, next),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });
    expect(await snapshot()).toEqual(afterFirst);
  });

  it('FGD-T19 a shipped unit is empty, and its code takes a new receipt', async () => {
    const bay = await seedLocation('storage');
    const shippedKey = await receiveInto(
      { itemId: await unitItem(), placeId: bay },
      { code: 'C1' },
    );
    const unit = await storedUnit('C1');
    await ship([{ handlingUnitId: unit.id }]);

    const refilledKey = await receiveInto(
      { itemId: await unitItem(), placeId: bay },
      { code: 'C1' },
    );

    expect((await storedUnit('C1')).id).toBe(unit.id);
    expect(await balanceOf(shippedKey)).toBe('0.000000');
    expect(await balanceOf(refilledKey)).toBe('10.000000');
  });
});
