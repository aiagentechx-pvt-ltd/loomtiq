import { and, count, eq, ne } from 'drizzle-orm';
import { jsonb, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { handlingUnitErrors, inventoryCommandLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  changeStatusCommand,
  receiveStockCommand,
  reverseMovementCommand,
  scrapCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { handlingUnitTypesPackSchema } from '../../domain';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { balance, movement, stockKey } from '../../infra/schema';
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

const database = useTestDatabase();
useFixtureDatabase(database);

const unitAudit = pgSchema('audit').table('audit_entry', {
  entityId: uuid('entity_id').notNull(),
  entity: text('entity').notNull(),
  fieldName: text('field_name').notNull(),
  afterValue: jsonb('after_value'),
});

const DAY = '2026-12-17';
const FULL_TREE_TIMEOUT_MS = 180_000;
const lineCount = inventoryCommandLimits.linesMax;

const palletPorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: [],
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        {
          key: 'type_pallet',
          messageKey: 'pack.pallet',
          maxContentKeys: 0,
          mayContain: ['type_roll', 'type_carton'],
        },
        { key: 'type_rack', messageKey: 'pack.rack', maxContentKeys: 0, mayContain: ['type_roll'] },
        { key: 'type_box', messageKey: 'pack.box', maxContentKeys: 5 },
        { key: 'type_roll', messageKey: 'pack.roll', maxContentKeys: 1 },
        { key: 'type_carton', messageKey: 'pack.carton', maxContentKeys: lineCount },
      ],
    }).types,
  }),
};

type Parent = { code: string; typeKey: string } | null;

function rollLine(itemId: string, placeId: string, unit: { code: string; parent: Parent }) {
  return {
    itemId,
    variantId: null,
    quantity: { value: '10', unit: 'NAR' },
    toLocationId: placeId,
    handlingUnit: { code: unit.code, typeKey: 'type_roll', parent: unit.parent },
  };
}

const pallet = (code: string): Parent => ({ code, typeKey: 'type_pallet' });

function receiveAt(branch: 0 | 1, lines: unknown[], commandId = uuidv7()) {
  const command = receiveStockCommand({ branchId: branchId(branch), ports: palletPorts });
  return runCommand(command, { commandId, businessDate: DAY, sourceDocument: null, lines });
}

async function unitItem(lotTracked = false) {
  const itemId = await seedItem({ unit: 'NAR' });
  const policy = { lotTracked, expiryRequired: false, handlingUnitTracked: true };
  await runCommand(setTrackingDimensionsCommand, { commandId: uuidv7(), itemId, ...policy });
  return itemId;
}

async function storedUnit(code: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(handlingUnit).where(eq(handlingUnit.code, code)),
  );
  const [row] = rows;
  if (row === undefined) {
    throw new Error(`No handling unit ${code} is stored.`);
  }
  return row;
}

async function keysInUnit(handlingUnitId: string): Promise<number> {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select({ total: count() }).from(stockKey).where(eq(stockKey.handlingUnitId, handlingUnitId)),
  );
  return row?.total ?? 0;
}

async function nonZeroKeysIn(handlingUnitId: string): Promise<number> {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx
      .select({ total: count() })
      .from(stockKey)
      .innerJoin(balance, eq(balance.stockKeyId, stockKey.id))
      .where(and(eq(stockKey.handlingUnitId, handlingUnitId), ne(balance.qtyBase, '0'))),
  );
  return row?.total ?? 0;
}

async function auditedParentOf(handlingUnitId: string): Promise<unknown> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({ afterValue: unitAudit.afterValue })
      .from(unitAudit)
      .where(
        and(
          eq(unitAudit.entity, 'handling_unit'),
          eq(unitAudit.entityId, handlingUnitId),
          eq(unitAudit.fieldName, 'parent_handling_unit_id'),
        ),
      ),
  );
  expect(rows).toHaveLength(1);
  return rows[0]?.afterValue;
}

async function snapshot() {
  const [units] = await asUser(database, clerk(), (tx) =>
    tx.select({ total: count() }).from(handlingUnit),
  );
  return { units: units?.total ?? 0, movements: await countRows(movement) };
}

function firstKeyOf(posted: { lines: readonly { toStockKeyId: string }[] }): string {
  const [line] = posted.lines;
  if (line === undefined) {
    throw new Error('The posting returned no line.');
  }
  return line.toStockKeyId;
}

function toDamaged(stockKeyId: string, quantity: string) {
  return runCommand(changeStatusCommand({ branchId: branchId(), ports: palletPorts }), {
    commandId: uuidv7(),
    businessDate: DAY,
    reasonCode: 'write_off',
    dispositionId: null,
    lines: [
      {
        stockKeyId,
        quantity: { value: quantity, unit: 'NAR' },
        toStatus: 'damaged',
        toStatusReason: null,
      },
    ],
  });
}

describe('receipt onto pallets, and room on status change and reversal', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-M2-T11b TC1 makes a new pallet with no stock lines, and a later roll joins it', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    await receiveAt(0, [
      rollLine(itemId, bay, { code: 'R1', parent: pallet('P1') }),
      rollLine(itemId, bay, { code: 'R2', parent: pallet('P1') }),
    ]);
    const parent = await storedUnit('P1');
    expect(parent).toMatchObject({
      typeKey: 'type_pallet',
      parentHandlingUnitId: null,
      branchId: branchId(),
    });
    expect(await keysInUnit(parent.id)).toBe(0);
    for (const code of ['R1', 'R2']) {
      const roll = await storedUnit(code);
      expect(roll.parentHandlingUnitId).toBe(parent.id);
      expect(await auditedParentOf(roll.id)).toBe(parent.id);
    }
    expect(await auditedParentOf(parent.id)).toBeNull();

    await receiveAt(0, [rollLine(itemId, bay, { code: 'R3', parent: pallet('P1') })]);
    expect((await storedUnit('R3')).parentHandlingUnitId).toBe(parent.id);
    expect(await snapshot()).toEqual({ units: 4, movements: 2 });
  });

  it('INV-M2-T11b TC1 lets two receipts add a new roll each to one pallet at the same time', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    await receiveAt(0, [rollLine(itemId, bay, { code: 'R1', parent: pallet('P1') })]);
    const outcomes = await Promise.allSettled([
      receiveAt(0, [rollLine(itemId, bay, { code: 'R2', parent: pallet('P1') })]),
      receiveAt(0, [rollLine(itemId, bay, { code: 'R3', parent: pallet('P1') })]),
    ]);
    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await snapshot()).toEqual({ units: 4, movements: 3 });
  });

  it('INV-M2-T11b TC2 refuses a new roll on a pallet that stands at another place', async () => {
    const itemId = await unitItem();
    const placeA = await seedLocation('storage');
    const placeB = await seedLocation('storage');
    await receiveAt(0, [rollLine(itemId, placeA, { code: 'R1', parent: pallet('P1') })]);
    const before = await snapshot();
    await expect(
      receiveAt(0, [rollLine(itemId, placeB, { code: 'R2', parent: pallet('P1') })]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'lines.0.handlingUnit.code', message: expect.stringContaining('R2') }],
    });
    expect(await snapshot()).toEqual(before);
  });

  it('INV-M2-T11b TC3 refuses a wrong parent at its field and stores nothing', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    await receiveAt(0, [rollLine(itemId, bay, { code: 'R1', parent: pallet('P1') })]);
    const currentParentId = (await storedUnit('P1')).id;
    await receiveAt(0, [rollLine(itemId, bay, { code: 'U1', parent: null })]);
    const before = await snapshot();
    const wrongParents = [
      {
        code: 'R5',
        parent: { code: 'B1', typeKey: 'type_box' },
        refusal: handlingUnitErrors.nestingNotAllowed.code,
        field: 'lines.0.handlingUnit.parent',
      },
      {
        code: 'R5',
        parent: { code: 'P1', typeKey: 'type_rack' },
        refusal: handlingUnitErrors.typeMismatch.code,
        field: 'lines.0.handlingUnit.parent.typeKey',
      },
      {
        code: 'R5',
        parent: { code: 'P5', typeKey: 'type_crate' },
        refusal: undefined,
        field: 'lines.0.handlingUnit.parent.typeKey',
      },
      {
        code: 'R1',
        parent: pallet('P2'),
        refusal: undefined,
        field: 'lines.0.handlingUnit.parent',
        message: currentParentId,
      },
      {
        code: 'U1',
        parent: pallet('P1'),
        refusal: undefined,
        field: 'lines.0.handlingUnit.parent',
        message: 'none',
      },
    ];
    for (const { code, parent, refusal, field, message } of wrongParents) {
      await expect(receiveAt(0, [rollLine(itemId, bay, { code, parent })])).rejects.toMatchObject({
        ...(refusal === undefined ? {} : { refusalCode: refusal }),
        fields: [
          {
            field,
            ...(message === undefined ? {} : { message: expect.stringContaining(message) }),
          },
        ],
      });
    }
    expect(await snapshot()).toEqual(before);
  });

  it(
    'INV-M2-T11b TC4 refuses one more line on a tree that holds the most lines, naming the pallet',
    async () => {
      const itemId = await unitItem(true);
      const bay = await seedLocation('storage');
      const cartonLine = (lot: string, carton: string) => ({
        ...rollLine(itemId, bay, { code: carton, parent: pallet('P1') }),
        handlingUnit: { code: carton, typeKey: 'type_carton', parent: pallet('P1') },
        lot: { code: lot },
      });
      const lots = Array.from({ length: lineCount }, (_, index) => `L${index + 1}`);
      await receiveAt(
        0,
        lots.map((lot) => cartonLine(lot, 'C1')),
      );
      await expect(receiveAt(0, [cartonLine('L0', 'C2')])).rejects.toMatchObject({
        refusalCode: handlingUnitErrors.full.code,
        fields: [
          {
            field: 'lines.0.handlingUnit',
            message: expect.stringContaining(`P1: ${lineCount + 1} > ${lineCount}`),
          },
        ],
      });
    },
    FULL_TREE_TIMEOUT_MS,
  );

  it('INV-M2-T11b TC5 refuses part of a roll changing status, and posts the whole roll', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    const { data: received } = await receiveAt(0, [
      rollLine(itemId, bay, { code: 'R1', parent: null }),
    ]);
    const rollKey = firstKeyOf(received);
    await expect(toDamaged(rollKey, '4')).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.full.code,
      fields: [{ field: 'lines.0.stockKeyId', message: expect.stringContaining('R1: 2 > 1') }],
    });
    expect(await balanceOf(rollKey)).toBe('10.000000');
    await toDamaged(rollKey, '10');
    expect(await balanceOf(rollKey)).toBe('0.000000');
  });

  it('INV-M2-T11b TC5 lets only one of two concurrent receipts fill an empty roll', async () => {
    const emptiedItemId = await unitItem();
    const firstItemId = await unitItem();
    const secondItemId = await unitItem();
    const bay = await seedLocation('storage');
    const { data: received } = await receiveAt(0, [
      rollLine(emptiedItemId, bay, { code: 'R1', parent: null }),
    ]);
    await runCommand(scrapCommand({ branchId: branchId(), ports: palletPorts }), {
      commandId: uuidv7(),
      businessDate: DAY,
      reasonCode: 'write_off',
      lines: [{ stockKeyId: firstKeyOf(received), quantity: { value: '10', unit: 'NAR' } }],
    });
    const roll = await storedUnit('R1');
    expect(await nonZeroKeysIn(roll.id)).toBe(0);

    const outcomes = await Promise.allSettled([
      receiveAt(0, [rollLine(firstItemId, bay, { code: 'R1', parent: null })]),
      receiveAt(0, [rollLine(secondItemId, bay, { code: 'R1', parent: null })]),
    ]);
    const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);
    const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({
      reason: { refusalCode: handlingUnitErrors.full.code },
    });
    expect(await nonZeroKeysIn(roll.id)).toBe(1);
  });

  it('INV-M2-T11b TC5 refuses reversing a scrap into a roll that was refilled', async () => {
    const firstItemId = await unitItem();
    const secondItemId = await unitItem();
    const bay = await seedLocation('storage');
    const { data: received } = await receiveAt(0, [
      rollLine(firstItemId, bay, { code: 'R1', parent: null }),
    ]);
    const rollKey = firstKeyOf(received);
    const { data: scrapped } = await runCommand(
      scrapCommand({ branchId: branchId(), ports: palletPorts }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        reasonCode: 'write_off',
        lines: [{ stockKeyId: rollKey, quantity: { value: '10', unit: 'NAR' } }],
      },
    );
    await receiveAt(0, [rollLine(secondItemId, bay, { code: 'R1', parent: null })]);
    const before = await snapshot();
    await expect(
      runCommand(reverseMovementCommand({ branchId: branchId(), ports: palletPorts }), {
        commandId: uuidv7(),
        businessDate: DAY,
        reasonCode: 'correction',
        movementId: scrapped.movementId,
      }),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.full.code,
      fields: [{ field: 'lines.0.stockKeyId', message: expect.stringContaining('R1: 2 > 1') }],
    });
    expect(await snapshot()).toEqual(before);
    expect(await balanceOf(rollKey)).toBe('0.000000');
  });

  it('INV-M2-T11b TC6 refuses a pallet of another branch at its field', async () => {
    const itemId = await unitItem();
    const homeBay = await seedLocation('storage');
    const otherBay = await seedLocation('storage', 1);
    await receiveAt(1, [rollLine(itemId, otherBay, { code: 'R1', parent: pallet('P9') })]);
    expect((await storedUnit('P9')).branchId).toBe(branchId(1));
    const before = await snapshot();
    await expect(
      receiveAt(0, [rollLine(itemId, homeBay, { code: 'R2', parent: pallet('P9') })]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [
        { field: 'lines.0.handlingUnit.parent.code', message: expect.stringContaining('P9') },
      ],
    });
    expect(await snapshot()).toEqual(before);
  });

  it('INV-M2-T11b TC6 replays a pallet receipt without a second pallet', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    const commandId = uuidv7();
    const lines = [rollLine(itemId, bay, { code: 'R1', parent: pallet('P1') })];
    const first = await receiveAt(0, lines, commandId);
    const replay = await receiveAt(0, lines, commandId);
    expect(replay.data).toEqual(first.data);
    const posted = await snapshot();
    expect(posted).toEqual({ units: 2, movements: 1 });
    const changed = [rollLine(itemId, bay, { code: 'R1', parent: pallet('P2') })];
    await expect(receiveAt(0, changed, commandId)).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
    expect(await snapshot()).toEqual(posted);
  });
});
