import { count, eq } from 'drizzle-orm';
import { jsonb, pgSchema, uuid } from 'drizzle-orm/pg-core';
import { placeRuleErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  changeStatusCommand,
  locationPath,
  putAwayCommand,
  putAwayHandlingUnitsCommand,
  receiveStockCommand,
  setInspectionRequiredCommand,
  transferCommand,
} from '../../index';
import { insertLocation } from '../../infra/location-repository';
import { insertPlaceRule } from '../../infra/place-rule-repository';
import { balance, location, movement, movementLine, stockKey } from '../../infra/schema';
import { DAY, nar, receiveAt, unitItem, unitPorts, unitReads } from './handling-unit-fixtures';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  countRows,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'NAR';
const FEW_LINES = 1;
const MANY_LINES = 50;
const EXTRA_STATEMENTS_FOR_RULES = 1;

const receiptProbe = pgSchema('write').table('command_receipt', {
  commandId: uuid('command_id').primaryKey(),
  result: jsonb('result'),
});

const placeZones = () => ({
  zones: [
    { key: 'general', messageKey: 'pack.sample.zone.general', statuses: ['available' as const] },
    { key: 'held', messageKey: 'pack.sample.zone.held', statuses: ['quality_hold' as const] },
    {
      key: 'either',
      messageKey: 'pack.sample.zone.either',
      statuses: ['available' as const, 'quality_hold' as const],
    },
  ],
});
const zonePorts = { ...unitPorts, placeZones };
const { storedUnit } = unitReads(database);

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
});

async function placeWithRule(zoneKey: string | null): Promise<string> {
  const placeId = await seedLocation('storage');
  await ruleOn(placeId, zoneKey);
  return placeId;
}

async function ruleOn(locationId: string, zoneKey: string | null): Promise<void> {
  await asUser(database, clerk(), (tx) =>
    insertPlaceRule(tx, writeStamp(clerk()), {
      branchId: branchId(),
      locationId,
      zoneKey,
      capacityUnits: null,
    }),
  );
}

async function pathOf(placeId: string): Promise<string> {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select({ path: location.path }).from(location).where(eq(location.id, placeId)),
  );
  if (row === undefined) {
    throw new Error(`No place ${placeId} is stored.`);
  }
  return row.path;
}

/** A place under a parent, so only the parent can carry the rule. */
async function childPlaceOf(parentId: string): Promise<string> {
  const id = uuidv7();
  const code = `bin_${id.slice(-8)}`;
  const parentPath = await pathOf(parentId);
  await asUser(database, clerk(), (tx) =>
    insertLocation(tx, {
      id,
      branchId: branchId(),
      parentId,
      locationType: 'storage',
      code,
      name: 'Bin',
      path: locationPath(parentPath, code),
      tenantId: clerk().tenantId,
      actorId: clerk().id,
      at: new Date(),
    }),
  );
  return id;
}

/** Receives 10 of a new item at a receiving dock and returns the dock and the stock key. */
async function holdAtDock(): Promise<{ dockId: string; keyId: string }> {
  const itemId = await seedItem({ unit: UNIT });
  await runCommand(setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId,
    inspectionRequired: true,
  });
  const dockId = await seedLocation('receiving');
  const { data: received } = await receiveStockAt(itemId, dockId, qty('10', UNIT));
  return { dockId, keyId: received.lines[0]?.toStockKeyId ?? '' };
}

async function availableOnRack(): Promise<{ rackId: string; keyId: string }> {
  const itemId = await seedItem({ unit: UNIT });
  const rackId = await seedLocation('storage');
  const { data: received } = await receiveStockAt(itemId, rackId, qty('10', UNIT));
  return { rackId, keyId: received.lines[0]?.toStockKeyId ?? '' };
}

function moveBody(keyIds: readonly string[], toLocationId: string) {
  return {
    commandId: uuidv7(),
    businessDate: DAY,
    lines: keyIds.map((stockKeyId) => ({ stockKeyId, quantity: qty('1', UNIT), toLocationId })),
  };
}

const putAway = (keyIds: readonly string[], toLocationId: string) =>
  runCommand(
    putAwayCommand({ branchId: branchId(), ports: zonePorts }),
    moveBody(keyIds, toLocationId),
  );

const transfer = (keyIds: readonly string[], toLocationId: string) =>
  runCommand(
    transferCommand({ branchId: branchId(), ports: zonePorts }),
    moveBody(keyIds, toLocationId),
  );

/** Everything a posting writes, counted; a refused move must leave all of it as it was. */
async function writtenRows() {
  const [receipts] = await asUser(database, clerk(), (tx) =>
    tx.select({ total: count() }).from(receiptProbe),
  );
  return {
    movements: await countRows(movement),
    lines: await countRows(movementLine),
    keys: await countRows(stockKey),
    balances: await countRows(balance),
    receipts: receipts?.total ?? 0,
    quantities: (
      await asUser(database, clerk(), (tx) =>
        tx.select({ stockKeyId: balance.stockKeyId, quantity: balance.qtyBase }).from(balance),
      )
    )
      .map((row) => `${row.stockKeyId} ${row.quantity}`)
      .sort(),
  };
}

async function refusedMoveWritesNothing(attempt: () => Promise<unknown>, expectedField: string) {
  const before = await writtenRows();
  await expect(attempt()).rejects.toMatchObject({
    refusalCode: placeRuleErrors.zoneMismatch.code,
    fields: [{ field: expectedField }],
  });
  expect(await writtenRows()).toEqual(before);
}

/** A box at a receiving dock holding one item on quality hold and one available. */
async function mixedBoxAtDock(): Promise<string> {
  const heldItemId = await unitItem();
  await runCommand(setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId: heldItemId,
    inspectionRequired: true,
  });
  const freeItemId = await unitItem();
  const dockId = await seedLocation('receiving');
  await receiveAt(
    0,
    [heldItemId, freeItemId].map((itemId) => ({
      itemId,
      variantId: null,
      quantity: nar('10'),
      toLocationId: dockId,
      handlingUnit: { code: 'B1', typeKey: 'type_box', parent: null },
    })),
  );
  return (await storedUnit('B1')).id;
}

function putAwayUnits(handlingUnitId: string, toLocationId: string) {
  return runCommand(putAwayHandlingUnitsCommand({ branchId: branchId(), ports: zonePorts }), {
    commandId: uuidv7(),
    businessDate: DAY,
    lines: [{ handlingUnitId, toLocationId }],
  });
}

/** The statements of a transfer of `lineCount` lines into a place with a zone, with and without the pack's zones. */
async function transferStatements(lineCount: number, withZones: boolean): Promise<number> {
  const itemIds = await Promise.all(
    Array.from({ length: lineCount }, () => seedItem({ unit: UNIT })),
  );
  const rackId = await seedLocation('storage');
  const { data: received } = await runCommand(
    receiveStockCommand({ branchId: branchId(), ports: unitPorts }),
    {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument: null,
      lines: itemIds.map((itemId) => ({
        itemId,
        variantId: null,
        quantity: qty('10', UNIT),
        toLocationId: rackId,
      })),
    },
  );
  const target = await placeWithRule('general');
  const ports = withZones ? zonePorts : unitPorts;
  const caller = { ...(await callerOf(clerk())), db: counting.db };
  counting.reset();
  await executeCommand(
    caller,
    transferCommand({ branchId: branchId(), ports }),
    moveBody(
      received.lines.map((line) => line.toStockKeyId),
      target,
    ),
  );
  return counting.statements();
}

describe('place zones on put-away and transfer', () => {
  it('#929 TC1 refuses a quality hold put away into a general zone, naming the status and the place, and writes nothing', async () => {
    const { dockId, keyId } = await holdAtDock();
    const generalId = await placeWithRule('general');
    const generalPath = await pathOf(generalId);
    expect(dockId).not.toBe(generalId);

    await expect(putAway([keyId], generalId)).rejects.toMatchObject({
      refusalCode: placeRuleErrors.zoneMismatch.code,
      fields: [
        {
          field: 'lines.0.toLocationId',
          message: expect.stringContaining(`quality_hold at ${generalPath} in zone general`),
        },
      ],
    });
    await refusedMoveWritesNothing(() => putAway([keyId], generalId), 'lines.0.toLocationId');
    expect(await balanceOf(keyId)).toBe('10.000000');
  });

  it('#929 TC1 takes the rule of the nearest parent place when the target has none', async () => {
    const { keyId } = await holdAtDock();
    const parentId = await placeWithRule('general');
    const childId = await childPlaceOf(parentId);

    await refusedMoveWritesNothing(() => putAway([keyId], childId), 'lines.0.toLocationId');
  });

  it('#929 TC2 puts an available unit away into a general zone', async () => {
    const itemId = await seedItem({ unit: UNIT });
    const dockId = await seedLocation('receiving');
    const { data: received } = await receiveStockAt(itemId, dockId, qty('10', UNIT));
    const generalId = await placeWithRule('general');

    const { data: placed } = await putAway([received.lines[0]?.toStockKeyId ?? ''], generalId);

    expect(await balanceOf(placed.lines[0]?.toStockKeyId ?? '')).toBe('1.000000');
  });

  it('#929 TC3 posts as before into a place with no rule anywhere', async () => {
    const { keyId } = await holdAtDock();
    const plainId = await seedLocation('storage');

    const { data: placed } = await putAway([keyId], plainId);

    expect(await balanceOf(placed.lines[0]?.toStockKeyId ?? '')).toBe('1.000000');
  });

  it('#929 TC3 posts a rule that names no zone as before', async () => {
    const { keyId } = await holdAtDock();
    const capacityOnlyId = await placeWithRule(null);

    await expect(putAway([keyId], capacityOnlyId)).resolves.toBeDefined();
  });

  it('#929 TC3 posts when the host gave no pack zones, because no zone is known', async () => {
    const { keyId } = await holdAtDock();
    const generalId = await placeWithRule('general');

    await expect(
      runCommand(
        putAwayCommand({ branchId: branchId(), ports: unitPorts }),
        moveBody([keyId], generalId),
      ),
    ).resolves.toBeDefined();
  });

  it('#929 TC4 refuses a transfer into a zone that does not take the status', async () => {
    const { keyId } = await availableOnRack();
    const heldId = await placeWithRule('held');

    await refusedMoveWritesNothing(() => transfer([keyId], heldId), 'lines.0.toLocationId');
  });

  it('#929 TC5 does not check a status change inside a place', async () => {
    const { rackId, keyId } = await availableOnRack();
    await ruleOn(rackId, 'general');

    const { data: changed } = await runCommand(
      changeStatusCommand({ branchId: branchId(), ports: zonePorts }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        reasonCode: 'write_off',
        dispositionId: null,
        lines: [
          {
            stockKeyId: keyId,
            quantity: qty('1', UNIT),
            toStatus: 'damaged',
            toStatusReason: null,
          },
        ],
      },
    );

    expect(changed.lineIds).toHaveLength(1);
  });

  it.each([FEW_LINES, MANY_LINES])(
    '#929 TC6 reads the rules in one extra statement for %i lines',
    async (lineCount) => {
      const without = await transferStatements(lineCount, false);
      const withRules = await transferStatements(lineCount, true);

      expect(withRules - without).toBe(EXTRA_STATEMENTS_FOR_RULES);
    },
  );

  it('#929 TC7 refuses a unit holding two statuses when the zone takes only one of them', async () => {
    const boxId = await mixedBoxAtDock();
    const heldId = await placeWithRule('held');
    const generalId = await placeWithRule('general');

    // Each single-status zone refuses it, so every status in the tree is checked, not just one.
    await refusedMoveWritesNothing(() => putAwayUnits(boxId, heldId), 'lines.0.toLocationId');
    await refusedMoveWritesNothing(() => putAwayUnits(boxId, generalId), 'lines.0.toLocationId');
  });

  it('#929 TC7 puts the mixed unit away into a zone that takes both statuses', async () => {
    const boxId = await mixedBoxAtDock();
    const eitherId = await placeWithRule('either');

    const { data: moved } = await putAwayUnits(boxId, eitherId);

    expect(moved.lines).toHaveLength(2);
  });
});
