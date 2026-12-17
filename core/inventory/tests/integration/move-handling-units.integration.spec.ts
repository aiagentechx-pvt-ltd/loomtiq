import { and, asc, count, eq } from 'drizzle-orm';
import { jsonb, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import {
  handlingUnitErrors,
  inventoryCommandErrors,
  inventoryCommandLimits,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  issueHandlingUnitsToProductionCommand,
  putAwayHandlingUnitsCommand,
  receiveStockCommand,
  returnHandlingUnitsFromProductionCommand,
  reverseMovementCommand,
  scrapCommand,
  setInspectionRequiredCommand,
  setTrackingDimensionsCommand,
  transferHandlingUnitsCommand,
  type PlaceStockFactoryInput,
} from '../../index';
import { handlingUnitTypesPackSchema } from '../../domain';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { movement, movementLine, stockKey } from '../../infra/schema';
import {
  balanceOf,
  branchId,
  clerk,
  countRows,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const DAY = '2026-12-17';
const LARGE_MOVE_TIMEOUT_MS = 180_000;
const linesMax = inventoryCommandLimits.linesMax;

const database = useTestDatabase();
useFixtureDatabase(database);

const auditEntry = pgSchema('audit').table('audit_entry', {
  entityId: uuid('entity_id').notNull(),
  entity: text('entity').notNull(),
  action: text('action').notNull(),
  fieldName: text('field_name').notNull(),
  beforeValue: jsonb('before_value'),
  afterValue: jsonb('after_value'),
});

const unitPorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: [],
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        {
          key: 'type_pallet',
          messageKey: 'pack.pallet',
          maxContentKeys: 0,
          mayContain: ['type_box'],
        },
        { key: 'type_box', messageKey: 'pack.box', maxContentKeys: 5 },
        { key: 'type_carton', messageKey: 'pack.carton', maxContentKeys: linesMax },
      ],
    }).types,
  }),
};

type MoveFactory = typeof transferHandlingUnitsCommand;
type Parent = { code: string; typeKey: string } | null;
interface UnitLine {
  handlingUnitId: string;
  toLocationId: string;
}

const pallet = (code: string): Parent => ({ code, typeKey: 'type_pallet' });
const nar = (value: string) => ({ value, unit: 'NAR' });

function factoryAt(branch: 0 | 1 = 0): PlaceStockFactoryInput {
  return { branchId: branchId(branch), ports: unitPorts };
}

async function unitItem(lotTracked = false) {
  const itemId = await seedItem({ unit: 'NAR' });
  const policy = { lotTracked, expiryRequired: false, handlingUnitTracked: true };
  await runCommand(setTrackingDimensionsCommand, { commandId: uuidv7(), itemId, ...policy });
  return itemId;
}

function receiveAt(branch: 0 | 1, lines: unknown[]) {
  return runCommand(receiveStockCommand(factoryAt(branch)), {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument: null,
    lines,
  });
}

/** Receives 10 into a box, maybe on a pallet, and returns the box's stock key. */
async function receiveBox(
  stock: { itemId: string; placeId: string },
  box: { code: string; parent?: Parent },
  branch: 0 | 1 = 0,
): Promise<string> {
  const { data: received } = await receiveAt(branch, [
    {
      itemId: stock.itemId,
      variantId: null,
      quantity: nar('10'),
      toLocationId: stock.placeId,
      handlingUnit: { code: box.code, typeKey: 'type_box', parent: box.parent ?? null },
    },
  ]);
  const [line] = received.lines;
  if (line === undefined) {
    throw new Error(`The receipt into ${box.code} returned no line.`);
  }
  return line.toStockKeyId;
}

function move(
  command: MoveFactory,
  lines: UnitLine[],
  options: { commandId?: string; branch?: 0 | 1 } = {},
) {
  return runCommand(command(factoryAt(options.branch)), {
    commandId: options.commandId ?? uuidv7(),
    businessDate: DAY,
    lines,
  });
}

function reverse(movementId: string) {
  return runCommand(reverseMovementCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate: DAY,
    reasonCode: 'correction',
    movementId,
  });
}

/** The one stored row a lookup names; none means the setup went wrong. */
function theRow<Row>(rows: readonly Row[], named: string): Row {
  const [row] = rows;
  if (row === undefined) {
    throw new Error(`No ${named} is stored.`);
  }
  return row;
}

const storedUnit = async (code: string) =>
  theRow(
    await asUser(database, clerk(), (tx) =>
      tx.select().from(handlingUnit).where(eq(handlingUnit.code, code)),
    ),
    `handling unit ${code}`,
  );

const keyRow = async (stockKeyId: string) =>
  theRow(
    await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.id, stockKeyId)),
    ),
    `stock key ${stockKeyId}`,
  );

const movementTypeOf = async (movementId: string) =>
  theRow(
    await asUser(database, clerk(), (tx) =>
      tx.select({ type: movement.movementType }).from(movement).where(eq(movement.id, movementId)),
    ),
    `movement ${movementId}`,
  ).type;

async function parentUpdatesOf(handlingUnitId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({ before: auditEntry.beforeValue, after: auditEntry.afterValue })
      .from(auditEntry)
      .where(
        and(
          eq(auditEntry.entity, 'handling_unit'),
          eq(auditEntry.entityId, handlingUnitId),
          eq(auditEntry.action, 'update'),
          eq(auditEntry.fieldName, 'parent_handling_unit_id'),
        ),
      ),
  );
}

async function snapshot() {
  const parents = await asUser(database, clerk(), (tx) =>
    tx
      .select({ code: handlingUnit.code, parent: handlingUnit.parentHandlingUnitId })
      .from(handlingUnit)
      .orderBy(asc(handlingUnit.code)),
  );
  const [audits] = await asUser(database, clerk(), (tx) =>
    tx.select({ total: count() }).from(auditEntry),
  );
  return {
    parents,
    audits: audits?.total ?? 0,
    movements: await countRows(movement),
    lines: await countRows(movementLine),
    keys: await countRows(stockKey),
  };
}

describe('move whole handling units', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-M2-T14 TC1 puts a box away from receiving to storage as one movement of its whole key', async () => {
    const itemId = await unitItem();
    const dock = await seedLocation('receiving');
    const bay = await seedLocation('storage');
    const boxKey = await receiveBox({ itemId, placeId: dock }, { code: 'B1' });
    const box = await storedUnit('B1');

    const { data: moved } = await move(putAwayHandlingUnitsCommand, [
      { handlingUnitId: box.id, toLocationId: bay },
    ]);

    expect(await movementTypeOf(moved.movementId)).toBe('put_away');
    expect(moved.lines).toHaveLength(1);
    const [line] = moved.lines;
    expect(line).toMatchObject({
      handlingUnitId: box.id,
      lineId: moved.lineIds[0],
      fromStockKeyId: boxKey,
    });
    const toKey = await keyRow(line?.toStockKeyId ?? '');
    expect(toKey).toMatchObject({ handlingUnitId: box.id, locationId: bay, itemId });
    expect(await balanceOf(boxKey)).toBe('0.000000');
    expect(await balanceOf(toKey.id)).toBe('10.000000');
  });

  it('INV-M2-T14 TC2 transfers a pallet with two boxes in one movement; the boxes keep the pallet', async () => {
    const bay = await seedLocation('storage');
    const rack = await seedLocation('storage');
    const firstKey = await receiveBox(
      { itemId: await unitItem(), placeId: bay },
      { code: 'B1', parent: pallet('P1') },
    );
    const secondKey = await receiveBox(
      { itemId: await unitItem(), placeId: bay },
      { code: 'B2', parent: pallet('P1') },
    );
    const palletRow = await storedUnit('P1');

    const { data: moved } = await move(transferHandlingUnitsCommand, [
      { handlingUnitId: palletRow.id, toLocationId: rack },
    ]);

    expect(await movementTypeOf(moved.movementId)).toBe('transfer');
    const boxIds = [(await storedUnit('B1')).id, (await storedUnit('B2')).id];
    expect(moved.lines.map((line) => line.fromStockKeyId).sort()).toEqual(
      [firstKey, secondKey].sort(),
    );
    expect(moved.lines.map((line) => line.handlingUnitId).sort()).toEqual([...boxIds].sort());
    for (const line of moved.lines) {
      expect(await keyRow(line.toStockKeyId)).toMatchObject({ locationId: rack });
      expect(await balanceOf(line.toStockKeyId)).toBe('10.000000');
    }
    expect(await storedUnit('B1')).toMatchObject({ parentHandlingUnitId: palletRow.id });
    expect(await storedUnit('B2')).toMatchObject({ parentHandlingUnitId: palletRow.id });
  });

  it('INV-M2-T14 TC3 issues an available box to production, refuses a held one, and returns it', async () => {
    const bay = await seedLocation('storage');
    const line = await seedLocation('production');
    const boxKey = await receiveBox({ itemId: await unitItem(), placeId: bay }, { code: 'B1' });
    const heldItem = await unitItem();
    await runCommand(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId: heldItem,
      inspectionRequired: true,
    });
    const heldKey = await receiveBox({ itemId: heldItem, placeId: bay }, { code: 'H1' });
    const box = await storedUnit('B1');

    const { data: issued } = await move(issueHandlingUnitsToProductionCommand, [
      { handlingUnitId: box.id, toLocationId: line },
    ]);
    expect(await movementTypeOf(issued.movementId)).toBe('issue_production');
    const atLine = issued.lines[0]?.toStockKeyId ?? '';
    expect(await keyRow(atLine)).toMatchObject({ locationId: line, handlingUnitId: box.id });

    const before = await snapshot();
    await expect(
      move(issueHandlingUnitsToProductionCommand, [
        { handlingUnitId: (await storedUnit('H1')).id, toLocationId: line },
      ]),
    ).rejects.toMatchObject({
      fields: [{ field: 'lines.0.handlingUnitId', message: expect.stringContaining(heldKey) }],
    });
    expect(await snapshot()).toEqual(before);

    const { data: returned } = await move(returnHandlingUnitsFromProductionCommand, [
      { handlingUnitId: box.id, toLocationId: bay },
    ]);
    expect(await movementTypeOf(returned.movementId)).toBe('return_production');
    expect(returned.lines[0]?.toStockKeyId).toBe(boxKey);
    expect(await balanceOf(boxKey)).toBe('10.000000');
    expect(await balanceOf(atLine)).toBe('0.000000');
  });

  it('INV-M2-T14 TC4 moves a box off its pallet in the same posting, with one audited unit row', async () => {
    const bay = await seedLocation('storage');
    const rack = await seedLocation('storage');
    const movedKey = await receiveBox(
      { itemId: await unitItem(), placeId: bay },
      { code: 'B1', parent: pallet('P1') },
    );
    const stayingKey = await receiveBox(
      { itemId: await unitItem(), placeId: bay },
      { code: 'B2', parent: pallet('P1') },
    );
    const palletRow = await storedUnit('P1');
    const box = await storedUnit('B1');

    const { data: moved } = await move(transferHandlingUnitsCommand, [
      { handlingUnitId: box.id, toLocationId: rack },
    ]);

    expect(moved.lines).toHaveLength(1);
    expect(moved.lines[0]).toMatchObject({ handlingUnitId: box.id, fromStockKeyId: movedKey });
    expect(await balanceOf(movedKey)).toBe('0.000000');
    expect(await balanceOf(stayingKey)).toBe('10.000000');
    expect(await storedUnit('B1')).toMatchObject({
      parentHandlingUnitId: null,
      branchId: branchId(),
      version: box.version + 1,
    });
    expect(await storedUnit('B2')).toMatchObject({ parentHandlingUnitId: palletRow.id });
    expect(await parentUpdatesOf(box.id)).toEqual([{ before: palletRow.id, after: null }]);
  });

  interface RefusalSetup {
    readonly bay: string;
    readonly rack: string;
    readonly elsewhere: string;
    readonly unitId: (code: string) => Promise<string>;
  }

  async function refusalSetup(): Promise<RefusalSetup> {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    const rack = await seedLocation('storage');
    const elsewhere = await seedLocation('storage', 1);
    await receiveBox({ itemId, placeId: bay }, { code: 'B1', parent: pallet('P1') });
    await receiveBox({ itemId, placeId: elsewhere }, { code: 'X1' }, 1);
    const emptiedKey = await receiveBox({ itemId: await unitItem(), placeId: bay }, { code: 'E1' });
    await runCommand(scrapCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      reasonCode: 'write_off',
      lines: [{ stockKeyId: emptiedKey, quantity: nar('10') }],
    });
    return {
      bay,
      rack,
      elsewhere,
      unitId: async (code) => (await storedUnit(code)).id,
    };
  }

  it.each([
    {
      name: 'an unknown unit',
      command: transferHandlingUnitsCommand,
      lines: async (setup: RefusalSetup) => [
        { handlingUnitId: uuidv7(), toLocationId: setup.rack },
      ],
      field: 'lines.0.handlingUnitId',
      refusal: undefined,
      message: 'The handling unit was not found.',
    },
    {
      name: "another branch's unit",
      command: transferHandlingUnitsCommand,
      lines: async (setup: RefusalSetup) => [
        { handlingUnitId: await setup.unitId('X1'), toLocationId: setup.rack },
      ],
      field: 'lines.0.handlingUnitId',
      refusal: handlingUnitErrors.notHere.code,
    },
    {
      name: 'a unit named with its own pallet',
      command: transferHandlingUnitsCommand,
      lines: async (setup: RefusalSetup) => [
        { handlingUnitId: await setup.unitId('P1'), toLocationId: setup.rack },
        { handlingUnitId: await setup.unitId('B1'), toLocationId: setup.rack },
      ],
      field: 'lines.1.handlingUnitId',
      refusal: undefined,
      message: 'It already moves with the unit it sits in.',
    },
    {
      name: 'an empty unit',
      command: transferHandlingUnitsCommand,
      lines: async (setup: RefusalSetup) => [
        { handlingUnitId: await setup.unitId('E1'), toLocationId: setup.rack },
      ],
      field: 'lines.0.handlingUnitId',
      refusal: undefined,
      message: 'An empty unit has no place.',
    },
    {
      name: 'a to-location in another branch',
      command: transferHandlingUnitsCommand,
      lines: async (setup: RefusalSetup) => [
        { handlingUnitId: await setup.unitId('B1'), toLocationId: setup.elsewhere },
      ],
      field: 'lines.0.toLocationId',
      refusal: undefined,
    },
    {
      name: 'the same place',
      command: transferHandlingUnitsCommand,
      lines: async (setup: RefusalSetup) => [
        { handlingUnitId: await setup.unitId('B1'), toLocationId: setup.bay },
      ],
      field: 'lines.0.toLocationId',
      refusal: undefined,
    },
    {
      name: 'a route the type does not allow',
      command: putAwayHandlingUnitsCommand,
      lines: async (setup: RefusalSetup) => [
        { handlingUnitId: await setup.unitId('B1'), toLocationId: setup.rack },
      ],
      field: 'lines.0.toLocationId',
      refusal: inventoryCommandErrors.routeNotAllowed.code,
    },
  ])('INV-M2-T14 TC5 refuses $name at its field', async (refused) => {
    const { command, lines, field, refusal } = refused;
    // Rows without a refusal code are told apart by their message, so each can fail on its own.
    const message = 'message' in refused ? refused.message : undefined;
    const setup = await refusalSetup();
    const body = await lines(setup);
    const before = await snapshot();
    await expect(move(command, body)).rejects.toMatchObject({
      ...(refusal === undefined ? {} : { refusalCode: refusal }),
      fields: [
        { field, ...(message === undefined ? {} : { message: expect.stringContaining(message) }) },
      ],
    });
    expect(await snapshot()).toEqual(before);
  });

  it(
    'INV-M2-T14 TC6 refuses units whose contents together pass the line limit',
    async () => {
      const itemId = await unitItem(true);
      const bay = await seedLocation('storage');
      const rack = await seedLocation('storage');
      const cartonLines = (carton: string, lotCount: number) =>
        Array.from({ length: lotCount }, (_, index) => ({
          itemId,
          variantId: null,
          quantity: nar('1'),
          toLocationId: bay,
          handlingUnit: { code: carton, typeKey: 'type_carton', parent: null },
          lot: { code: `${carton}-L${index + 1}` },
        }));
      const firstCount = 300;
      const secondCount = linesMax + 1 - firstCount;
      await receiveAt(0, cartonLines('C1', firstCount));
      await receiveAt(0, cartonLines('C2', secondCount));
      const before = await snapshot();

      await expect(
        move(transferHandlingUnitsCommand, [
          { handlingUnitId: (await storedUnit('C1')).id, toLocationId: rack },
          { handlingUnitId: (await storedUnit('C2')).id, toLocationId: rack },
        ]),
      ).rejects.toMatchObject({
        refusalCode: handlingUnitErrors.tooLarge.code,
        fields: [
          { field: 'lines', message: expect.stringContaining(`${linesMax + 1} > ${linesMax}`) },
        ],
      });
      expect(await snapshot()).toEqual(before);
    },
    LARGE_MOVE_TIMEOUT_MS,
  );

  it('INV-M2-T14 TC7 reverses a move that took a box off its pallet; the parent stays null', async () => {
    const bay = await seedLocation('storage');
    const rack = await seedLocation('storage');
    const boxKey = await receiveBox(
      { itemId: await unitItem(), placeId: bay },
      { code: 'B1', parent: pallet('P1') },
    );
    await receiveBox(
      { itemId: await unitItem(), placeId: bay },
      { code: 'B2', parent: pallet('P1') },
    );
    const box = await storedUnit('B1');
    const { data: moved } = await move(transferHandlingUnitsCommand, [
      { handlingUnitId: box.id, toLocationId: rack },
    ]);

    await reverse(moved.movementId);

    expect(await balanceOf(boxKey)).toBe('10.000000');
    expect(await balanceOf(moved.lines[0]?.toStockKeyId ?? '')).toBe('0.000000');
    expect(await storedUnit('B1')).toMatchObject({ parentHandlingUnitId: null });
  });

  it('INV-M2-T14 TC8 refuses a unit or a place of another branch, nothing stored', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    const elsewhere = await seedLocation('storage', 1);
    const otherRack = await seedLocation('storage', 1);
    await receiveBox({ itemId, placeId: bay }, { code: 'B1' });
    const box = await storedUnit('B1');
    const before = await snapshot();

    await expect(
      move(transferHandlingUnitsCommand, [{ handlingUnitId: box.id, toLocationId: otherRack }], {
        branch: 1,
      }),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'lines.0.handlingUnitId' }],
    });
    await expect(
      move(transferHandlingUnitsCommand, [{ handlingUnitId: box.id, toLocationId: elsewhere }]),
    ).rejects.toMatchObject({ fields: [{ field: 'lines.0.toLocationId' }] });
    expect(await snapshot()).toEqual(before);
  });

  it('INV-M2-T14 TC8 replays a move and refuses a changed body', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    const rack = await seedLocation('storage');
    const otherRack = await seedLocation('storage');
    await receiveBox({ itemId, placeId: bay }, { code: 'B1', parent: pallet('P1') });
    const box = await storedUnit('B1');
    const commandId = uuidv7();
    const lines = [{ handlingUnitId: box.id, toLocationId: rack }];

    const first = await move(transferHandlingUnitsCommand, lines, { commandId });
    const afterFirst = await snapshot();
    const replayed = await move(transferHandlingUnitsCommand, lines, { commandId });

    expect(replayed.data).toEqual(first.data);
    expect(await snapshot()).toEqual(afterFirst);
    expect(await parentUpdatesOf(box.id)).toHaveLength(1);
    await expect(
      move(transferHandlingUnitsCommand, [{ handlingUnitId: box.id, toLocationId: otherRack }], {
        commandId,
      }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });
});
