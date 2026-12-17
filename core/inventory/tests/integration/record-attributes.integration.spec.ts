import { and, eq } from 'drizzle-orm';
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { handlingUnitErrors, trackingErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  receiveStockCommand,
  recordAttributesCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { attributeDefinitionsPackSchema, handlingUnitTypesPackSchema } from '../../domain';
import { attributeValue } from '../../infra/attribute-value-schema';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { findOrCreateLots } from '../../infra/lot-repository';
import { lot } from '../../infra/schema';
import {
  branchId,
  clerk,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { seedItem as seedItemOf, writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const auditEntry = pgSchema('audit').table('audit_entry', {
  fieldName: text('field_name').notNull(),
  entityId: uuid('entity_id').notNull(),
  entity: text('entity').notNull(),
});

const GRANTED = new Set([
  'inventory.receipt.save',
  'inventory.tracking-policy.save',
  'inventory.attribute.save',
]);
const REASON = 'remeasure';
const SUPPLIER_LENGTH = { code: 'attr_len', value: '100', unit: 'MTR', source: 'supplier' };
const MEASURED_LENGTH = { code: 'attr_len', value: '98.5', unit: 'MTR', source: 'measured' };

const measurePorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: attributeDefinitionsPackSchema.parse({
      attributes: [
        {
          code: 'attr_len',
          messageKey: 'pack.attr_len',
          appliesTo: ['handling_unit'],
          valueType: 'decimal',
          unitCode: 'MTR',
          sources: ['supplier', 'measured'],
        },
        {
          code: 'attr_wid',
          messageKey: 'pack.attr_wid',
          appliesTo: ['handling_unit'],
          valueType: 'decimal',
          unitCode: 'CMT',
          sources: ['supplier', 'measured'],
        },
        {
          code: 'attr_shade',
          messageKey: 'pack.attr_shade',
          appliesTo: ['lot'],
          valueType: 'text',
          sources: ['measured'],
        },
        {
          code: 'attr_note',
          messageKey: 'pack.attr_note',
          appliesTo: ['handling_unit'],
          valueType: 'text',
          sources: ['supplier'],
        },
        {
          code: 'attr_tag',
          messageKey: 'pack.attr_tag',
          appliesTo: ['handling_unit'],
          valueType: 'text',
          sources: ['supplier', 'measured'],
        },
      ],
    }).attributes,
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        {
          key: 'type_roll',
          messageKey: 'pack.roll',
          maxContentKeys: 1,
          attributes: ['attr_len', 'attr_wid', 'attr_note'],
        },
      ],
    }).types,
  }),
};

async function trackedItem(tracking: { lot: boolean; unit: boolean }) {
  const itemId = await seedItem({ unit: 'NAR' });
  await runCommand(
    setTrackingDimensionsCommand,
    {
      commandId: uuidv7(),
      itemId,
      lotTracked: tracking.lot,
      expiryRequired: false,
      handlingUnitTracked: tracking.unit,
    },
    GRANTED,
  );
  return itemId;
}

/** Receives stock into a roll of the given branch, with the supplier's length. */
async function receiveRoll(code: string, onBranch: 0 | 1 = 0): Promise<string> {
  const itemId = await trackedItem({ lot: false, unit: true });
  const bin = await seedLocation('storage', onBranch);
  await runCommand(
    receiveStockCommand({ branchId: branchId(onBranch), ports: measurePorts }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-06',
      sourceDocument: null,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: { value: '10', unit: 'NAR' },
          toLocationId: bin,
          handlingUnit: { code, typeKey: 'type_roll', attributes: [SUPPLIER_LENGTH] },
        },
      ],
    },
    GRANTED,
  );
  return unitIdOf(code);
}

async function unitIdOf(code: string): Promise<string> {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select({ id: handlingUnit.id }).from(handlingUnit).where(eq(handlingUnit.code, code)),
  );
  if (row === undefined) {
    throw new Error(`Handling unit ${code} was not stored.`);
  }
  return row.id;
}

async function receiveLot(code: string): Promise<string> {
  const itemId = await trackedItem({ lot: true, unit: false });
  const bin = await seedLocation('storage');
  await runCommand(
    receiveStockCommand({ branchId: branchId(), ports: measurePorts }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-06',
      sourceDocument: null,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: { value: '10', unit: 'NAR' },
          toLocationId: bin,
          lot: { code },
        },
      ],
    },
    GRANTED,
  );
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select({ id: lot.id }).from(lot).where(eq(lot.code, code)),
  );
  if (row === undefined) {
    throw new Error(`Lot ${code} was not stored.`);
  }
  return row.id;
}

async function otherTenantLotId(): Promise<string> {
  const other = database.fixture.tenants[1]?.users.corporate;
  if (other === undefined) {
    throw new Error('the fixture needs a second tenant');
  }
  const { itemId } = await seedItemOf(database, other, `item_${uuidv7().slice(-6)}`);
  const stored = await asUser(database, other, (tx) =>
    findOrCreateLots(tx, writeStamp(other), [
      {
        itemId,
        code: 'FOREIGN',
        originPartyId: null,
        originLotCode: null,
        manufactureDate: null,
        expiryDate: null,
        retestDate: null,
      },
    ]),
  );
  const foreign = stored.get(itemId)?.get('FOREIGN');
  if (foreign === undefined) {
    throw new Error('The other tenant lot was not stored.');
  }
  return foreign.id;
}

function record(target: { kind: string; id: string }, attributes: unknown[], commandId = uuidv7()) {
  return runCommand(
    recordAttributesCommand({ branchId: branchId(), ports: measurePorts }),
    { commandId, target, reasonCode: REASON, attributes },
    GRANTED,
  );
}

async function storedValues() {
  return asUser(database, clerk(), (tx) => tx.select().from(attributeValue));
}

async function auditFieldNames(entityId: string): Promise<string[]> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: auditEntry.fieldName })
      .from(auditEntry)
      .where(and(eq(auditEntry.entity, 'attribute_value'), eq(auditEntry.entityId, entityId))),
  );
  return rows.map((row) => row.fieldName);
}

describe('record a measured attribute', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-M2-T12 TC1 adds a measured length next to the supplier length of a roll', async () => {
    const unitId = await receiveRoll('R1');

    const { data: recorded } = await record({ kind: 'handling_unit', id: unitId }, [
      MEASURED_LENGTH,
    ]);

    const rows = (await storedValues()).filter((row) => row.attributeCode === 'attr_len');
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          handlingUnitId: unitId,
          source: 'supplier',
          valueDecimal: '100.000000',
          valueUnit: 'MTR',
          reasonCode: null,
        }),
        expect.objectContaining({
          id: recorded.attributeValueIds[0],
          handlingUnitId: unitId,
          lotId: null,
          source: 'measured',
          valueDecimal: '98.500000',
          valueUnit: 'MTR',
          reasonCode: REASON,
        }),
      ]),
    );
    const [firstId] = recorded.attributeValueIds;
    expect(await auditFieldNames(firstId ?? '')).toEqual(
      expect.arrayContaining(['subject_kind', 'subject_id', 'attribute_codes', 'reason_code']),
    );
  });

  it('INV-M2-T12 TC2 adds a measured text value to a lot', async () => {
    const lotId = await receiveLot('L1');

    const { data: recorded } = await record({ kind: 'lot', id: lotId }, [
      { code: 'attr_shade', value: 'deep blue', source: 'measured' },
    ]);

    expect(await storedValues()).toMatchObject([
      {
        id: recorded.attributeValueIds[0],
        lotId,
        handlingUnitId: null,
        attributeCode: 'attr_shade',
        valueText: 'deep blue',
        source: 'measured',
        reasonCode: REASON,
      },
    ]);
  });

  it.each([
    {
      label: 'a code the pack does not define',
      bad: { code: 'attr_z', value: 'x', source: 'measured' },
      error: trackingErrors.attributeNotDefined,
    },
    {
      label: 'a definition that excludes measured values',
      bad: { code: 'attr_note', value: 'x', source: 'measured' },
      error: trackingErrors.attributeSourceNotAllowed,
    },
    {
      label: 'a decimal in the wrong unit',
      bad: { code: 'attr_wid', value: '150', unit: 'KGM', source: 'measured' },
      error: trackingErrors.attributeValueInvalid,
    },
    {
      label: 'a code the type of the unit does not carry',
      bad: { code: 'attr_tag', value: 'x', source: 'measured' },
      error: trackingErrors.attributeNotDefined,
    },
  ])('INV-M2-T12 TC3 refuses $label and stores nothing', async ({ bad, error }) => {
    const unitId = await receiveRoll('R1');
    const before = await storedValues();

    await expect(
      record({ kind: 'handling_unit', id: unitId }, [MEASURED_LENGTH, bad]),
    ).rejects.toMatchObject({
      refusalCode: error.code,
      fields: [{ field: 'attributes.1' }],
    });

    expect(await storedValues()).toEqual(before);
  });

  it('INV-M2-T12 TC4 refuses an unknown lot, an unknown unit and another tenant lot', async () => {
    const foreignLotId = await otherTenantLotId();
    const shade = [{ code: 'attr_shade', value: 'blue', source: 'measured' }];
    const targets = [
      { kind: 'lot', id: uuidv7() },
      { kind: 'handling_unit', id: uuidv7() },
      { kind: 'lot', id: foreignLotId },
    ];

    for (const target of targets) {
      await expect(record(target, shade)).rejects.toMatchObject({
        fields: [{ field: 'target.id', message: expect.stringContaining(target.id) }],
      });
    }

    expect(await storedValues()).toEqual([]);
  });

  it('INV-M2-T12 TC5 refuses a unit of another branch and a branch outside the scope', async () => {
    const unitId = await receiveRoll('R9', 1);
    const before = await storedValues();

    await expect(
      record({ kind: 'handling_unit', id: unitId }, [MEASURED_LENGTH]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'target.id' }],
    });
    await expect(
      runCommand(
        recordAttributesCommand({ branchId: uuidv7(), ports: measurePorts }),
        {
          commandId: uuidv7(),
          target: { kind: 'handling_unit', id: unitId },
          reasonCode: REASON,
          attributes: [MEASURED_LENGTH],
        },
        GRANTED,
      ),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });

    expect(await storedValues()).toEqual(before);
  });

  it('INV-M2-T12 TC6 returns the stored result on replay and refuses a changed body', async () => {
    const unitId = await receiveRoll('R1');
    const commandId = uuidv7();
    const target = { kind: 'handling_unit', id: unitId };
    const first = await record(target, [MEASURED_LENGTH], commandId);
    const rowsAfterFirst = await storedValues();

    const replay = await record(target, [MEASURED_LENGTH], commandId);

    expect(replay.data).toEqual(first.data);
    expect(await storedValues()).toEqual(rowsAfterFirst);
    await expect(
      record(target, [{ ...MEASURED_LENGTH, value: '97' }], commandId),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });
});
