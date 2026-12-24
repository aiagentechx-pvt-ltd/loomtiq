import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  adjustCommand,
  changeStatusCommand,
  finishCountingCommand,
  issueAgainstRequestCommand,
  openStockCountCommand,
  raiseMaterialRequestCommand,
  receiveStockCommand,
  recordCountedQuantitiesCommand,
  scrapCommand,
  setInspectionRequiredCommand,
  setTrackingDimensionsCommand,
  shipHandlingUnitsCommand,
  transferHandlingUnitsCommand,
} from '../../index';
import type { EnteredUnits, EntryDecimals } from '../../application/ports';
import { allocate, raise, receive } from './allocation-fixtures';
import { DAY, factoryAt, receiveAt, unitReads } from './handling-unit-fixtures';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  BUSINESS_DATE,
  LEGACY_UNIT,
  OLD_FRACTION,
  WHOLE_UNIT,
  lineBody,
  oldFractionalStock,
  wholeStock,
} from './old-stock-fixtures';
import {
  finishBody,
  openBody,
  readStoredCount,
  readStoredLines,
  recordBody,
  seedStockCountSeries,
} from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);

const COUNT_SAVE = new Set(['inventory.stock-count.save']);
const COUNT_EDIT = new Set(['inventory.stock-count.edit']);
const WITH_ISSUE = new Set(['inventory.issue-production.save']);
const HALF_HOLD = '5.25';
const PART_HOLD = '4.25';

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
});

function tooPrecise(field: string) {
  return {
    refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
    fields: [{ field }],
  };
}

/** Makes every unit seeded since `known` a whole unit, as old stock reads once decimals are limited. */
function becomeWholeSince(known: ReadonlySet<string>) {
  for (const unitId of unitCodeOf.keys()) {
    if (!known.has(unitId)) {
      unitCodeOf.set(unitId, WHOLE_UNIT);
    }
  }
}

describe('#968 tenant unit codes', () => {
  const tenantPorts = {
    ...ports,
    entryDecimals: async (_tx: unknown, { unitCodes }: EnteredUnits) =>
      new Map<string, EntryDecimals>(
        unitCodes.map((code) => [
          code,
          code === 'PCS' ? { kind: 'unit_list', decimals: 0 } : { kind: 'not_listed' },
        ]),
      ),
  };

  it('#968 TC1 refuses 10.5 of a tenant unit code the unit table gives 0 decimals', async () => {
    const itemId = await seedItem({ unit: 'PCS' });
    const storage = await seedLocation('storage');
    const receive = (value: string) =>
      runCommand(
        receiveStockCommand({ branchId: branchId(), ports: tenantPorts }),
        lineBody(
          [
            {
              itemId,
              variantId: null,
              quantity: qty(value, 'PCS'),
              toLocationId: storage,
            },
          ],
          { sourceDocument: null },
        ),
      );

    await expect(receive('10.5')).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
      fields: [
        { field: 'lines.0.quantity', message: expect.stringContaining('10.5 PCS, at most 0') },
      ],
    });
    const { data: received } = await receive('10');

    expect(await balanceOf(received.lines[0]?.toStockKeyId ?? '')).toBe('10.000000');
  });
});

describe('#968 whole rest of old stock', () => {
  it('#968 TC3 takes -10.5 as the whole rest of an old key with a negative adjustment', async () => {
    const stock = await wholeStock();
    const old = await oldFractionalStock(stock.storage);

    await runCommand(
      adjustCommand({ branchId: branchId(), ports }),
      lineBody([{ stockKeyId: old.keyId, quantity: qty(`-${OLD_FRACTION}`, WHOLE_UNIT) }], {
        reasonCode: 'count_variance',
      }),
    );

    expect(await balanceOf(old.keyId)).toBe('0.000000');
  });

  it('#968 TC3 takes what is left of a partly reserved old key and refuses other fractions', async () => {
    await seedMaterialRequestSeries();
    const known = new Set(unitCodeOf.keys());
    const itemId = await seedItem({ unit: LEGACY_UNIT });
    const keyId = await receive(itemId, OLD_FRACTION);
    const raised = await raise([{ itemId, value: '4.25' }]);
    await allocate(raised.lineIds);
    becomeWholeSince(known);
    const scrap = (value: string) =>
      runCommand(
        scrapCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: keyId, quantity: qty(value, WHOLE_UNIT) }], {
          reasonCode: 'write_off',
        }),
      );

    await expect(scrap('5.5')).rejects.toMatchObject(tooPrecise('lines.0.quantity'));
    await scrap('6.25');

    expect(await balanceOf(keyId)).toBe('4.250000');
  });

  it('#968 TC3 counts an old key as 10.5 and refuses 10.5 on a new whole key', async () => {
    const stock = await wholeStock();
    const old = await oldFractionalStock(stock.storage);
    await seedStockCountSeries(database);
    const opened = await executeCommand(
      await callerOf(clerk(), COUNT_SAVE),
      openStockCountCommand({ branchId: branchId(), ports }),
      openBody([stock.storage]),
    );
    const lines = await readStoredLines(database, opened.data.stockCountId);
    const record = async (countedOnNew: string) =>
      executeCommand(
        await callerOf(clerk(), COUNT_EDIT),
        recordCountedQuantitiesCommand({ branchId: branchId(), ports }),
        recordBody(
          opened.data.stockCountId,
          lines.map((line) => ({
            countLineId: line.id,
            counted: qty(line.stockKeyId === old.keyId ? OLD_FRACTION : countedOnNew, WHOLE_UNIT),
          })),
        ),
      );

    await expect(record(OLD_FRACTION)).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
    });
    await record('10');
    await executeCommand(
      await callerOf(clerk(), COUNT_EDIT),
      finishCountingCommand({ branchId: branchId() }),
      finishBody(
        opened.data.stockCountId,
        (await readStoredCount(database, opened.data.stockCountId))?.version ?? 0,
      ),
    );

    expect((await readStoredCount(database, opened.data.stockCountId))?.state).toBe('review');
  });
});

describe('#968 issue against a request on an old fractional hold', () => {
  const issueBody = (requestId: string, reservationId: string, value: string) => ({
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    materialRequestId: requestId,
    lines: [{ reservationId, quantity: qty(value, WHOLE_UNIT) }],
  });
  const issue = async (body: ReturnType<typeof issueBody>) =>
    executeCommand(
      await callerOf(clerk(), WITH_ISSUE),
      issueAgainstRequestCommand({ branchId: branchId(), ports }),
      body,
    );

  async function oldHeldKey(holds: readonly string[]) {
    await seedMaterialRequestSeries();
    const known = new Set(unitCodeOf.keys());
    const itemId = await seedItem({ unit: LEGACY_UNIT });
    const keyId = await receive(itemId, OLD_FRACTION);
    const requests: { requestId: string; reservationId: string }[] = [];
    for (const value of holds) {
      const raised = await raise([{ itemId, value }]);
      const [reservationId = ''] = await allocate(raised.lineIds);
      requests.push({ requestId: raised.requestId, reservationId });
    }
    becomeWholeSince(known);
    return { keyId, requests };
  }

  it('#968 TC3 issues the whole old hold of 10.5 and refuses part of it', async () => {
    const { keyId, requests } = await oldHeldKey([OLD_FRACTION]);
    const [held] = requests;

    await expect(
      issue(issueBody(held?.requestId ?? '', held?.reservationId ?? '', '5.2')),
    ).rejects.toMatchObject(tooPrecise('lines.0.quantity'));
    await issue(issueBody(held?.requestId ?? '', held?.reservationId ?? '', OLD_FRACTION));

    expect(await balanceOf(keyId)).toBe('0.000000');
  });

  it('#968 TC3 issues an old hold that is only part of its key', async () => {
    const { keyId, requests } = await oldHeldKey([PART_HOLD]);
    const [held] = requests;

    await issue(issueBody(held?.requestId ?? '', held?.reservationId ?? '', PART_HOLD));

    expect(await balanceOf(keyId)).toBe('6.250000');
  });

  it('#968 TC3 issues two old holds of one key, one after the other', async () => {
    const { keyId, requests } = await oldHeldKey([HALF_HOLD, HALF_HOLD]);

    for (const held of requests) {
      await issue(issueBody(held.requestId, held.reservationId, HALF_HOLD));
    }

    expect(await balanceOf(keyId)).toBe('0.000000');
  });
});

describe('#968 material request', () => {
  it('#968 TC1 refuses 10.5 pieces on a request line', async () => {
    await seedMaterialRequestSeries();
    const itemId = await seedItem({ unit: WHOLE_UNIT });
    const floor = await seedLocation('production');

    await expect(
      runCommand(raiseMaterialRequestCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        neededBy: '2026-12-25',
        toLocationId: floor,
        lines: [{ itemId, variantId: null, quantity: qty(OLD_FRACTION, WHOLE_UNIT) }],
      }),
    ).rejects.toMatchObject(tooPrecise('lines.0.quantity'));
  });
});

describe('#968 stock that quality and whole units send as stored', () => {
  it('#968 TC3 decides two old receipts on one awaiting_qc key, one after the other', async () => {
    const known = new Set(unitCodeOf.keys());
    const itemId = await seedItem({ unit: LEGACY_UNIT });
    await runCommand(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired: true,
    });
    const storage = await seedLocation('storage');
    const first = await receiveStockAt(itemId, storage, qty(OLD_FRACTION, LEGACY_UNIT));
    await receiveStockAt(itemId, storage, qty(OLD_FRACTION, LEGACY_UNIT));
    const heldKey = first.data.lines[0]?.toStockKeyId ?? '';
    becomeWholeSince(known);
    const unchecked = changeStatusCommand({ branchId: branchId(), ports });
    const checked = changeStatusCommand({
      branchId: branchId(),
      ports,
      quantitiesAlreadyChecked: true,
    });
    const decide = (command: typeof unchecked) =>
      runCommand(
        command,
        lineBody(
          [
            {
              stockKeyId: heldKey,
              quantity: qty(OLD_FRACTION, WHOLE_UNIT),
              toStatus: 'available',
              toStatusReason: null,
            },
          ],
          { reasonCode: 'inspection_passed', dispositionId: uuidv7() },
        ),
      );

    await expect(decide(unchecked)).rejects.toMatchObject(tooPrecise('lines.0.quantity'));
    await decide(checked);
    await decide(checked);

    expect(await balanceOf(heldKey)).toBe('0.000000');
  });

  it('#968 TC3 moves and ships a whole unit that holds a fraction', async () => {
    const known = new Set(unitCodeOf.keys());
    const itemId = await seedItem({ unit: LEGACY_UNIT });
    await runCommand(setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId,
      lotTracked: false,
      expiryRequired: false,
      handlingUnitTracked: true,
    });
    const storage = await seedLocation('storage');
    const rack = await seedLocation('storage');
    const { data: received } = await receiveAt(0, [
      {
        itemId,
        variantId: null,
        quantity: qty(OLD_FRACTION, LEGACY_UNIT),
        toLocationId: storage,
        handlingUnit: { code: 'BX-OLD', typeKey: 'type_box', parent: null },
      },
    ]);
    becomeWholeSince(known);
    const unitId = (await storedUnit('BX-OLD')).id;

    const { data: moved } = await runCommand(transferHandlingUnitsCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      lines: [{ handlingUnitId: unitId, toLocationId: rack }],
    });
    const { data: shipped } = await runCommand(shipHandlingUnitsCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument: { type: 'dispatch', id: uuidv7(), code: 'DSP-968' },
      lines: [{ handlingUnitId: unitId }],
    });

    expect(await balanceOf(received.lines[0]?.toStockKeyId ?? '')).toBe('0.000000');
    expect(await balanceOf(moved.lines[0]?.toStockKeyId ?? '')).toBe('0.000000');
    expect(shipped.lines).toHaveLength(1);
  });
});
