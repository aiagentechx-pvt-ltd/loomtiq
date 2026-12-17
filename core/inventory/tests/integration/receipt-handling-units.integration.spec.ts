import { and, count, eq } from 'drizzle-orm';
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { handlingUnitErrors, trackingErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  issueToProductionCommand,
  openingBalanceCommand,
  putAwayCommand,
  receiveStockCommand,
  returnFromProductionCommand,
  scrapCommand,
  setTrackingDimensionsCommand,
  transferCommand,
} from '../../index';
import { attributeDefinitionsPackSchema, handlingUnitTypesPackSchema } from '../../domain';
import { attributeValue } from '../../infra/attribute-value-schema';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { movement, stockKey } from '../../infra/schema';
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

const auditEntry = pgSchema('audit').table('audit_entry', {
  entity: text('entity').notNull(),
  entityId: uuid('entity_id').notNull(),
  action: text('action').notNull(),
  fieldName: text('field_name').notNull(),
});

const BUSINESS_DATE = '2026-12-06';
const TEN = { value: '10', unit: 'NAR' };
const RED = { code: 'attr_a', value: 'red', source: 'supplier' };

const unitPorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: attributeDefinitionsPackSchema.parse({
      attributes: [
        {
          code: 'attr_a',
          messageKey: 'pack.attr_a',
          appliesTo: ['lot', 'handling_unit'],
          valueType: 'text',
          sources: ['supplier'],
        },
      ],
    }).attributes,
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        { key: 'type_box', messageKey: 'pack.box', maxContentKeys: 5 },
        { key: 'type_bag', messageKey: 'pack.bag', maxContentKeys: 5 },
        {
          key: 'type_tagged',
          messageKey: 'pack.tagged',
          maxContentKeys: 5,
          requiredAttributes: ['attr_a'],
        },
        { key: 'type_roll', messageKey: 'pack.roll', maxContentKeys: 1 },
        { key: 'type_none', messageKey: 'pack.none', maxContentKeys: 0 },
      ],
    }).types,
  }),
};

interface LineShape {
  readonly lot?: string;
  readonly unit?: Record<string, unknown>;
}

function inboundLine(itemId: string, toLocationId: string, shape: LineShape = {}) {
  return {
    itemId,
    variantId: null,
    quantity: TEN,
    toLocationId,
    ...(shape.lot === undefined ? {} : { lot: { code: shape.lot } }),
    ...(shape.unit === undefined ? {} : { handlingUnit: shape.unit }),
  };
}

function box(code: string, fields: Record<string, unknown> = {}) {
  return { code, typeKey: 'type_box', ...fields };
}

function receive(lines: unknown[], commandId = uuidv7()) {
  return runCommand(receiveStockCommand({ branchId: branchId(), ports: unitPorts }), {
    commandId,
    businessDate: BUSINESS_DATE,
    sourceDocument: null,
    lines,
  });
}

async function trackedItem(tracking: { lot: boolean; unit: boolean }) {
  const itemId = await seedItem({ unit: 'NAR' });
  await runCommand(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId,
    lotTracked: tracking.lot,
    expiryRequired: false,
    handlingUnitTracked: tracking.unit,
  });
  return itemId;
}

async function countOf(table: typeof handlingUnit | typeof attributeValue): Promise<number> {
  const [row] = await asUser(database, clerk(), (tx) => tx.select({ total: count() }).from(table));
  return row?.total ?? 0;
}

async function storedCounts() {
  return {
    units: await countOf(handlingUnit),
    values: await countOf(attributeValue),
    movements: await countRows(movement),
    keys: await countRows(stockKey),
  };
}

async function unitByCode(code: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select().from(handlingUnit).where(eq(handlingUnit.code, code)),
  );
  if (row === undefined) {
    throw new Error(`Handling unit ${code} was not stored.`);
  }
  return row;
}

/** The lot and unit a stored key names; an unknown key fails the test. */
async function keyById(stockKeyId: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({ lotId: stockKey.lotId, handlingUnitId: stockKey.handlingUnitId })
      .from(stockKey)
      .where(eq(stockKey.id, stockKeyId)),
  );
  expect(rows).toHaveLength(1);
  return rows[0] ?? { lotId: null, handlingUnitId: null };
}

function toKeyOf(lines: readonly { toStockKeyId: string }[], index = 0): string {
  const stockKeyId = lines[index]?.toStockKeyId;
  if (stockKeyId === undefined) {
    throw new Error(`The posting returned no line ${index}.`);
  }
  return stockKeyId;
}

/** One insert audit per unit made (one row per field); joining the unit later adds none. */
async function expectAuditedOnce(unitId: string): Promise<void> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: auditEntry.fieldName })
      .from(auditEntry)
      .where(
        and(
          eq(auditEntry.entity, 'handling_unit'),
          eq(auditEntry.entityId, unitId),
          eq(auditEntry.action, 'insert'),
        ),
      ),
  );
  const fieldNames = rows.map((row) => row.fieldName);
  expect(fieldNames).toEqual(expect.arrayContaining(['code', 'type_key']));
  expect(fieldNames.filter((fieldName) => fieldName === 'code')).toHaveLength(1);
}

const refusalCases = [
  {
    label: 'a missing unit on an item kept in units',
    tracked: true,
    unit: undefined,
    code: trackingErrors.handlingUnitRequired.code,
    field: 'lines.0.handlingUnit',
  },
  {
    label: 'a unit on an item not kept in units',
    tracked: false,
    unit: box('U9'),
    code: trackingErrors.handlingUnitNotTracked.code,
    field: 'lines.0.handlingUnit',
  },
  {
    label: 'an unknown type',
    tracked: true,
    unit: { code: 'U9', typeKey: 'type_crate' },
    code: undefined,
    field: 'lines.0.handlingUnit.typeKey',
    message: 'type_crate',
  },
  {
    label: 'a stored unit of another type',
    tracked: true,
    unit: { code: 'U1', typeKey: 'type_bag' },
    code: handlingUnitErrors.typeMismatch.code,
    field: 'lines.0.handlingUnit.typeKey',
  },
  {
    label: 'a missing required attribute',
    tracked: true,
    unit: { code: 'U9', typeKey: 'type_tagged' },
    code: trackingErrors.attributeRequired.code,
    field: 'lines.0.handlingUnit.attributes',
  },
  {
    label: 'an attribute the pack does not define',
    tracked: true,
    unit: box('U9', { attributes: [{ code: 'attr_z', value: 'x', source: 'supplier' }] }),
    code: trackingErrors.attributeNotDefined.code,
    field: 'lines.0.handlingUnit.attributes.0',
  },
  {
    label: 'a parent whose type may not contain it',
    tracked: true,
    unit: box('U9', { parent: { code: 'P1', typeKey: 'type_box' } }),
    code: handlingUnitErrors.nestingNotAllowed.code,
    field: 'lines.0.handlingUnit.parent',
  },
];

/** Put-away, transfer, issue to production and return from production, each with its own command id. */
function placementAttempts(lines: unknown[]) {
  const context = { branchId: branchId(), ports: unitPorts };
  const body = () => ({ commandId: uuidv7(), businessDate: BUSINESS_DATE, lines });
  return [
    () => runCommand(putAwayCommand(context), body()),
    () => runCommand(transferCommand(context), body()),
    () => runCommand(issueToProductionCommand(context), body()),
    () => runCommand(returnFromProductionCommand(context), body()),
  ];
}

describe('receipt and opening balance into handling units', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-M2-T11 TC1 makes two units with their values, and a key holds a lot and a unit', async () => {
    const itemId = await trackedItem({ lot: true, unit: true });
    const bin = await seedLocation('storage');
    const { data: received } = await receive([
      inboundLine(itemId, bin, { lot: 'L1', unit: box('U1', { attributes: [RED] }) }),
      inboundLine(itemId, bin, { lot: 'L1', unit: box('U2') }),
    ]);
    const first = await unitByCode('U1');
    const second = await unitByCode('U2');
    const firstKey = await keyById(toKeyOf(received.lines, 0));
    const secondKey = await keyById(toKeyOf(received.lines, 1));
    expect(firstKey.handlingUnitId).toBe(first.id);
    expect(secondKey.handlingUnitId).toBe(second.id);
    expect(firstKey.lotId).not.toBeNull();
    expect(secondKey.lotId).toBe(firstKey.lotId);
    expect(await countOf(handlingUnit)).toBe(2);
    const values = await asUser(database, clerk(), (tx) => tx.select().from(attributeValue));
    expect(values).toMatchObject([{ handlingUnitId: first.id, lotId: null, valueText: 'red' }]);
    await expectAuditedOnce(first.id);
    await expectAuditedOnce(second.id);
  });

  it('INV-M2-T11 TC2 joins a unit at its place and refuses it at another place', async () => {
    const itemId = await trackedItem({ lot: true, unit: true });
    const placeA = await seedLocation('storage');
    const placeB = await seedLocation('storage');
    const { data: first } = await receive([
      inboundLine(itemId, placeA, { lot: 'L1', unit: box('U1') }),
    ]);
    const { data: joined } = await receive([
      inboundLine(itemId, placeA, { lot: 'L1', unit: box('U1', { attributes: [RED] }) }),
    ]);
    expect(toKeyOf(joined.lines)).toBe(toKeyOf(first.lines));
    expect(await balanceOf(toKeyOf(first.lines))).toBe('20.000000');
    expect(await countOf(attributeValue)).toBe(1);
    await expectAuditedOnce((await unitByCode('U1')).id);
    const before = await storedCounts();

    await expect(
      receive([inboundLine(itemId, placeB, { lot: 'L1', unit: box('U1') })]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'lines.0.handlingUnit.code', message: expect.stringContaining('U1') }],
    });
    await expect(
      receive([
        inboundLine(itemId, placeA, { lot: 'L1', unit: box('U3') }),
        inboundLine(itemId, placeB, { lot: 'L1', unit: box('U3') }),
      ]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'lines.1.handlingUnit.code' }],
    });
    expect(await storedCounts()).toEqual(before);
  });

  it('INV-M2-T11 TC2 refuses a unit that belongs to another branch', async () => {
    const itemId = await trackedItem({ lot: false, unit: true });
    const homeBin = await seedLocation('storage');
    const otherBranchBin = await seedLocation('storage', 1);
    const { data: received } = await receive([inboundLine(itemId, homeBin, { unit: box('U9') })]);
    const stockKeyId = toKeyOf(received.lines);
    await runCommand(scrapCommand({ branchId: branchId(), ports: unitPorts }), {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      reasonCode: 'write_off',
      lines: [{ stockKeyId, quantity: TEN }],
    });
    expect(await balanceOf(stockKeyId)).toBe('0.000000');
    const before = await storedCounts();

    await expect(
      runCommand(receiveStockCommand({ branchId: branchId(1), ports: unitPorts }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        sourceDocument: null,
        lines: [inboundLine(itemId, otherBranchBin, { unit: box('U9') })],
      }),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'lines.0.handlingUnit.code', message: expect.stringContaining('U9') }],
    });
    expect(await storedCounts()).toEqual(before);
  });

  it('INV-M2-T11 TC3 refuses a second line that makes a new unit with another type', async () => {
    const itemId = await trackedItem({ lot: false, unit: true });
    const bin = await seedLocation('storage');
    await expect(
      receive([
        inboundLine(itemId, bin, { unit: box('U4') }),
        inboundLine(itemId, bin, { unit: { code: 'U4', typeKey: 'type_bag' } }),
      ]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.typeMismatch.code,
      fields: [{ field: 'lines.1.handlingUnit.typeKey' }],
    });
    expect(await storedCounts()).toEqual({ units: 0, values: 0, movements: 0, keys: 0 });
  });

  it.each(refusalCases)(
    'INV-M2-T11 TC3 refuses $label at its field and stores nothing',
    async ({ tracked, unit, code, field, message }) => {
      const itemId = await trackedItem({ lot: false, unit: tracked });
      const bin = await seedLocation('storage');
      const setupItemId = await trackedItem({ lot: false, unit: true });
      await receive([inboundLine(setupItemId, bin, { unit: box('U1') })]);
      const before = await storedCounts();
      await expect(receive([inboundLine(itemId, bin, { unit })])).rejects.toMatchObject({
        ...(code === undefined ? {} : { refusalCode: code }),
        fields: [
          {
            field,
            ...(message === undefined ? {} : { message: expect.stringContaining(message) }),
          },
        ],
      });
      expect(await storedCounts()).toEqual(before);
    },
  );

  it('INV-M2-T11 TC4 refuses a line that would pass the type limit on keys', async () => {
    const firstItemId = await trackedItem({ lot: false, unit: true });
    const secondItemId = await trackedItem({ lot: false, unit: true });
    const bin = await seedLocation('storage');
    const roll = (code: string) => ({ code, typeKey: 'type_roll' });
    await expect(
      receive([
        inboundLine(firstItemId, bin, { unit: roll('R1') }),
        inboundLine(secondItemId, bin, { unit: roll('R1') }),
      ]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.full.code,
      fields: [{ field: 'lines.1.handlingUnit', message: expect.stringContaining('2 > 1') }],
    });
    await expect(
      receive([inboundLine(firstItemId, bin, { unit: { code: 'N1', typeKey: 'type_none' } })]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.full.code,
      fields: [{ field: 'lines.0.handlingUnit', message: expect.stringContaining('1 > 0') }],
    });
    expect(await countOf(handlingUnit)).toBe(0);

    await receive([inboundLine(firstItemId, bin, { unit: roll('R2') })]);
    await receive([inboundLine(firstItemId, bin, { unit: roll('R2') })]);
    await expect(
      receive([inboundLine(secondItemId, bin, { unit: roll('R2') })]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.full.code,
      fields: [{ field: 'lines.0.handlingUnit', message: expect.stringContaining('2 > 1') }],
    });
  });

  it('INV-M2-T11 TC5 refuses moving part of a unit and still scraps part of it', async () => {
    const itemId = await trackedItem({ lot: false, unit: true });
    const bin = await seedLocation('storage');
    const elsewhere = await seedLocation('storage');
    const { data: received } = await receive([inboundLine(itemId, bin, { unit: box('U1') })]);
    const stockKeyId = toKeyOf(received.lines);
    const part = { value: '4', unit: 'NAR' };
    const lines = [{ stockKeyId, quantity: part, toLocationId: elsewhere }];
    for (const attempt of placementAttempts(lines)) {
      await expect(attempt()).rejects.toMatchObject({
        refusalCode: handlingUnitErrors.moveRequired.code,
        fields: [{ field: 'lines.0.stockKeyId' }],
      });
    }
    await runCommand(scrapCommand({ branchId: branchId(), ports: unitPorts }), {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      reasonCode: 'write_off',
      lines: [{ stockKeyId, quantity: part }],
    });
    expect(await balanceOf(stockKeyId)).toBe('6.000000');
  });

  it('INV-M2-T11 TC6 refuses turning unit tracking off while unit stock is on hand', async () => {
    const itemId = await trackedItem({ lot: false, unit: true });
    const bin = await seedLocation('storage');
    await receive([inboundLine(itemId, bin, { unit: box('U1') })]);
    await expect(
      runCommand(setTrackingDimensionsCommand, {
        commandId: uuidv7(),
        itemId,
        lotTracked: false,
        expiryRequired: false,
        handlingUnitTracked: false,
      }),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.trackingChangeStrandsStock.code,
      fields: [{ field: 'handlingUnitTracked' }],
    });
  });

  it('INV-M2-T11 TC7 posts an opening balance into a unit', async () => {
    const itemId = await trackedItem({ lot: false, unit: true });
    const rack = await seedLocation('storage');
    const { data: opened } = await runCommand(
      openingBalanceCommand({ branchId: branchId(), ports: unitPorts }),
      {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        lines: [
          {
            ...inboundLine(itemId, rack, { unit: box('U1', { attributes: [RED] }) }),
            status: 'available',
          },
        ],
      },
    );
    const unit = await unitByCode('U1');
    const toKeyId = toKeyOf(opened.lines);
    expect((await keyById(toKeyId)).handlingUnitId).toBe(unit.id);
    expect(await balanceOf(toKeyId)).toBe('10.000000');
    expect(await countOf(attributeValue)).toBe(1);
    await expectAuditedOnce(unit.id);
  });

  it('INV-M2-T11 TC8 refuses another branch and replays without a second unit', async () => {
    const itemId = await trackedItem({ lot: false, unit: true });
    const rack = await seedLocation('storage');
    const elsewhere = await seedLocation('storage', 1);
    await expect(
      receive([inboundLine(itemId, elsewhere, { unit: box('U1', { attributes: [RED] }) })]),
    ).rejects.toMatchObject({ fields: [{ field: 'toLocationId' }] });
    expect(await storedCounts()).toEqual({ units: 0, values: 0, movements: 0, keys: 0 });

    const commandId = uuidv7();
    const lines = [inboundLine(itemId, rack, { unit: box('U1', { attributes: [RED] }) })];
    const first = await receive(lines, commandId);
    const replay = await receive(lines, commandId);
    expect(replay.data).toEqual(first.data);
    const posted = await storedCounts();
    expect(posted).toMatchObject({ units: 1, values: 1, movements: 1 });

    await expect(
      receive(
        [
          {
            ...inboundLine(itemId, rack, { unit: box('U1') }),
            quantity: { value: '11', unit: 'NAR' },
          },
        ],
        commandId,
      ),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(await storedCounts()).toEqual(posted);
  });
});
