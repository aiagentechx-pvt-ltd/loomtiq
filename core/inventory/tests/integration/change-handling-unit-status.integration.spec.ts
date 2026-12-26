import { eq } from 'drizzle-orm';
import {
  handlingUnitErrors,
  inventoryCommandErrors,
  qualityHoldReasonCode,
  stockCountErrors,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  changeHandlingUnitStatusCommand,
  changeStatusCommand,
  setInspectionRequiredCommand,
} from '../../index';
import { balance, movement, stockKey } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  DAY,
  factoryAt,
  nar,
  pallet,
  refusalMatcher,
  unitItem,
  unitReads,
  type Parent,
} from './handling-unit-fixtures';
import {
  balanceOf,
  callerOf,
  clerk,
  runCommand,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { receiveInto, shipUnits, stockSnapshot } from './ship-units-fixture';
import { insertStockCount } from './stock-count-fixture';

const damageSuspected = 'damage_suspected';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);
const snapshot = () => stockSnapshot(database);
const unitId = async (code: string) => (await storedUnit(code)).id;

const holdBody = async (...codes: string[]) => ({
  commandId: uuidv7(),
  businessDate: DAY,
  change: 'hold',
  reasonCode: damageSuspected,
  lines: await Promise.all(codes.map(async (code) => ({ handlingUnitId: await unitId(code) }))),
});

const releaseBody = async (...codes: string[]) => ({
  commandId: uuidv7(),
  businessDate: DAY,
  change: 'release',
  lines: await Promise.all(codes.map(async (code) => ({ handlingUnitId: await unitId(code) }))),
});

const changeUnits = (body: unknown) =>
  runCommand(changeHandlingUnitStatusCommand(factoryAt()), body);

/** Every stock key with something on hand in the units, as its status and reason. */
async function statesIn(...codes: string[]) {
  const states: string[] = [];
  for (const code of codes) {
    const handlingUnitId = await unitId(code);
    const rows = await asUser(database, clerk(), (tx) =>
      tx
        .select({ status: stockKey.status, reason: stockKey.statusReason, onHand: balance.qtyBase })
        .from(stockKey)
        .innerJoin(balance, eq(balance.stockKeyId, stockKey.id))
        .where(eq(stockKey.handlingUnitId, handlingUnitId)),
    );
    const held = rows.filter((row) => row.onHand !== '0.000000');
    states.push(...held.map((row) => `${code} ${row.status} ${row.reason} ${row.onHand}`).sort());
  }
  return states;
}

const statusChanges = () =>
  asUser(database, clerk(), (tx) =>
    tx.select().from(movement).where(eq(movement.movementType, 'status_change')),
  );

/** Receives 10 of a new item that must be inspected first, so it waits for quality. */
async function receiveForInspection(placeId: string, code: string, parent: Parent = null) {
  const itemId = await unitItem();
  await runCommand(setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId,
    inspectionRequired: true,
  });
  return receiveInto({ itemId, placeId }, { code, parent });
}

/** Moves a line's 10 pieces to a status the way quality's decision does. */
const decide = (stockKeyId: string, toStatus: string, toStatusReason: string | null) =>
  runCommand(changeStatusCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate: DAY,
    reasonCode: 'quality_decision',
    dispositionId: uuidv7(),
    lines: [{ stockKeyId, quantity: nar('10'), toStatus, toStatusReason }],
  });

describe('hold and release whole handling units', () => {
  let bay: string;

  const receiveTwoItemsInto = async (code: string) => {
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code });
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code });
  };

  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
    bay = await seedLocation('storage');
  });

  it('#1764 TC1 holds everything in the unit, in one audited movement', async () => {
    await receiveTwoItemsInto('C1');

    const { data: held } = await changeUnits({ ...(await holdBody('C1')), note: 'Torn corner' });

    expect(await statesIn('C1')).toEqual([
      `C1 quality_hold ${damageSuspected} 10.000000`,
      `C1 quality_hold ${damageSuspected} 10.000000`,
    ]);
    expect(await statusChanges()).toMatchObject([
      {
        id: held.movementId,
        reasonCode: damageSuspected,
        note: 'Torn corner',
        dispositionId: null,
      },
    ]);
    expect(held.lines).toHaveLength(2);
    for (const line of held.lines) {
      expect(line.handlingUnitId).toBe(await unitId('C1'));
      expect(await balanceOf(line.fromStockKeyId)).toBe('0.000000');
      expect(await balanceOf(line.toStockKeyId)).toBe('10.000000');
    }
    const audited = await asUser(database, clerk(), (tx) =>
      tx
        .select({ field: auditEntryProbe.fieldName, after: auditEntryProbe.afterValue })
        .from(auditEntryProbe)
        .where(eq(auditEntryProbe.entityId, held.movementId)),
    );
    expect(audited).toEqual(
      expect.arrayContaining([
        { field: 'movement_type', after: 'status_change' },
        { field: 'line_count', after: 2 },
        { field: 'reason_code', after: damageSuspected },
      ]),
    );
  });

  it('#1764 TC2 holds the nested units, which stay in the outer unit', async () => {
    for (const code of ['B1', 'B2']) {
      await receiveInto({ itemId: await unitItem(), placeId: bay }, { code, parent: pallet('P1') });
    }

    await changeUnits(await holdBody('P1'));

    expect(await statesIn('B1', 'B2')).toEqual([
      `B1 quality_hold ${damageSuspected} 10.000000`,
      `B2 quality_hold ${damageSuspected} 10.000000`,
    ]);
    expect((await storedUnit('B1')).parentHandlingUnitId).toBe(await unitId('P1'));
  });

  it('#1764 TC3 releases a unit that a person put on hold', async () => {
    await receiveTwoItemsInto('C1');
    await changeUnits(await holdBody('C1'));

    const { data: released } = await changeUnits(await releaseBody('C1'));

    expect(await statesIn('C1')).toEqual([
      'C1 available null 10.000000',
      'C1 available null 10.000000',
    ]);
    const posted = (await statusChanges()).find((row) => row.id === released.movementId);
    expect(posted).toMatchObject({ reasonCode: 'hold_released', dispositionId: null });
  });

  it("#1764 TC4 leaves quality's stock to quality: one waiting line refuses the whole unit", async () => {
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'C1' });
    await changeUnits(await holdBody('C1'));
    await receiveForInspection(bay, 'C1');
    const before = await snapshot();

    await expect(changeUnits(await releaseBody('C1'))).rejects.toMatchObject(
      refusalMatcher({
        field: 'lines.0.handlingUnitId',
        refusal: inventoryCommandErrors.dispositionRequired.code,
        message: 'C1',
      }),
    );
    expect(await snapshot()).toEqual(before);
  });

  it("#1764 TC4 leaves quality's stock in a nested unit to quality", async () => {
    await receiveInto(
      { itemId: await unitItem(), placeId: bay },
      { code: 'B1', parent: pallet('P1') },
    );
    await changeUnits(await holdBody('B1'));
    await receiveForInspection(bay, 'B2', pallet('P1'));
    const before = await snapshot();

    await expect(changeUnits(await releaseBody('P1'))).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.dispositionRequired.code,
    });
    expect(await snapshot()).toEqual(before);
  });

  it('#1764 TC4 a hold leaves the lines that already wait for quality as they are', async () => {
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'C1' });
    await receiveForInspection(bay, 'C1');

    const { data: held } = await changeUnits(await holdBody('C1'));

    expect(held.lines).toHaveLength(1);
    expect(await statesIn('C1')).toEqual([
      `C1 quality_hold ${qualityHoldReasonCode} 10.000000`,
      `C1 quality_hold ${damageSuspected} 10.000000`,
    ]);
  });

  it('#1764 TC4 a release leaves the lines that quality rejected as they are', async () => {
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'C1' });
    await changeUnits(await holdBody('C1'));
    await decide(await receiveForInspection(bay, 'C1'), 'blocked', 'rejected');

    await changeUnits(await releaseBody('C1'));

    expect(await statesIn('C1')).toEqual([
      'C1 available null 10.000000',
      'C1 blocked rejected 10.000000',
    ]);
  });

  it('#1764 TC5 refuses stock that is being counted', async () => {
    await receiveTwoItemsInto('A1');
    const countedBay = await seedLocation('storage');
    await receiveInto({ itemId: await unitItem(), placeId: countedBay }, { code: 'C1' });
    await insertStockCount(database, { locationIds: [countedBay] });
    const before = await snapshot();

    await expect(changeUnits(await holdBody('A1', 'C1'))).rejects.toMatchObject({
      refusalCode: stockCountErrors.stockFrozen.code,
      fields: [{ field: 'lines.1.handlingUnitId' }],
    });
    expect(await snapshot()).toEqual(before);
  });

  it('#1764 TC6 keeps a reservation safe: a unit with reserved stock is not held', async () => {
    await receiveTwoItemsInto('A1');
    const reservedKey = await receiveInto(
      { itemId: await unitItem(), placeId: bay },
      { code: 'C1' },
    );
    await asUser(database, clerk(), (tx) =>
      tx.update(balance).set({ reservedBase: '4' }).where(eq(balance.stockKeyId, reservedKey)),
    );
    const before = await snapshot();

    await expect(changeUnits(await holdBody('A1', 'C1'))).rejects.toMatchObject(
      refusalMatcher({
        field: 'lines.1.handlingUnitId',
        refusal: inventoryCommandErrors.insufficientStock.code,
        message: 'has 6 unreserved',
      }),
    );
    expect(await snapshot()).toEqual(before);
  });

  it('#1764 TC7 posts once when the same command is sent twice, and refuses a changed one', async () => {
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'C1' });
    const body = await holdBody('C1');

    const first = await changeUnits(body);
    const afterFirst = await snapshot();
    const replayed = await changeUnits(body);

    expect(replayed.data).toEqual(first.data);
    expect(await snapshot()).toEqual(afterFirst);
    await expect(changeUnits({ ...body, reasonCode: 'recount' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it.each([
    {
      name: 'a hold where nothing is available',
      body: () => holdBody('A1', 'H1'),
      message: 'nothing to hold. (H1)',
    },
    {
      name: 'a release where nobody held anything',
      body: () => releaseBody('H2', 'A1'),
      message: 'on hold. (A1)',
    },
  ])('#1764 refuses $name, naming the unit', async ({ body, message }) => {
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'A1' });
    for (const code of ['H1', 'H2']) {
      await receiveInto({ itemId: await unitItem(), placeId: bay }, { code });
      await changeUnits(await holdBody(code));
    }
    const before = await snapshot();

    await expect(changeUnits(await body())).rejects.toMatchObject(
      refusalMatcher({ field: 'lines.1.handlingUnitId', refusal: undefined, message }),
    );
    expect(await snapshot()).toEqual(before);
  });

  it('#1764 refuses an empty unit and a unit of another branch', async () => {
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'S1' });
    await shipUnits([{ handlingUnitId: await unitId('S1') }]);
    const otherBay = await seedLocation('storage', 1);
    await receiveInto({ itemId: await unitItem(), placeId: otherBay }, { code: 'Y1' }, 1);

    await expect(changeUnits(await holdBody('S1'))).rejects.toMatchObject(
      refusalMatcher({
        field: 'lines.0.handlingUnitId',
        refusal: undefined,
        message: 'An empty unit has no place.',
      }),
    );
    await expect(changeUnits(await holdBody('Y1'))).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
    });
  });

  it('#1764 refuses a person without the permission or outside the branch', async () => {
    await receiveInto({ itemId: await unitItem(), placeId: bay }, { code: 'C1' });
    const before = await snapshot();
    const body = await holdBody('C1');
    const command = changeHandlingUnitStatusCommand(factoryAt());

    await expect(runCommand(command, body, new Set())).rejects.toMatchObject({ code: 'AUTH-005' });
    const otherBranchUser = tenantBranchUser(homeTenant(database), 1);
    await expect(
      executeCommand(await callerOf(otherBranchUser), command, body),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });
    expect(await snapshot()).toEqual(before);
  });
});
