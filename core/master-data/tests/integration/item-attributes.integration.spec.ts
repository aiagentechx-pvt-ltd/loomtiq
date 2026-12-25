import { asc, eq } from 'drizzle-orm';
import type { AttributeInput } from '@loomtiq/contracts';
import { createItem, updateItem, type MasterDataWriteDeps } from '../../index';
import { findCurrentValues } from '../../infra/attribute-value-repository';
import { attributeValue } from '../../infra/schema';
import { definition, newItem, refusedFields, sent } from './attribute-fixtures';
import { admin, countItems, database, historyFor, scoped, write } from './helpers';

const definitions = {
  attributes: [
    definition({ code: 'attr_a' }),
    definition({ code: 'attr_decimal', valueType: 'decimal', unitCode: 'KGM' }),
    definition({ code: 'attr_count', valueType: 'decimal', unitCode: 'H87' }),
    definition({ code: 'attr_date', valueType: 'date' }),
    definition({ code: 'attr_boolean', valueType: 'boolean' }),
    definition({
      code: 'attr_enumerated',
      valueType: 'enumerated',
      allowedValues: [{ value: 'v1', messageKey: 'pack.sample.v1' }],
    }),
    definition({ code: 'attr_variant', appliesTo: ['variant'] }),
  ],
  classes: [],
};

function writeWithDefinitions(): MasterDataWriteDeps {
  return { ...write(), definitions };
}

async function savedItemId(attributes: AttributeInput[] = []): Promise<string> {
  const created = await createItem(writeWithDefinitions(), { ...newItem, attributes });
  return created.data.id;
}

function saveValues(id: string, version: number, attributes: unknown[]) {
  return updateItem(writeWithDefinitions(), id, {
    name: newItem.name,
    active: true,
    version,
    attributes,
  });
}

function storedRows(itemId: string) {
  return scoped(admin(), (tx) =>
    tx
      .select()
      .from(attributeValue)
      .where(eq(attributeValue.itemId, itemId))
      .orderBy(asc(attributeValue.subjectVersion), asc(attributeValue.attributeCode)),
  );
}

async function currentValues(itemId: string) {
  const values = await scoped(admin(), (tx) => findCurrentValues(tx, [itemId]));
  return Object.fromEntries(values.map(({ attribute }) => [attribute.code, attribute.value]));
}

async function auditOf(itemId: string, fieldName: string) {
  const history = await historyFor(admin(), 'item', itemId);
  return history
    .filter((entry) => entry.fieldName === fieldName)
    .map(({ before, after }) => ({ before, after }));
}

describe('attribute values saved with an item', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1458 TC1 adds a row stamped with the version the save produced', async () => {
    const id = await savedItemId();

    const updated = await saveValues(id, 1, [sent('attr_a', 'x')]);

    expect(updated.data.version).toBe(2);
    expect(await storedRows(id)).toMatchObject([
      { variantId: null, attributeCode: 'attr_a', subjectVersion: 2, valueText: 'x' },
    ]);
  });

  it('#1458 TC1 stores a value of every type with a new item', async () => {
    const id = await savedItemId([
      sent('attr_a', 'x'),
      sent('attr_decimal', '-1.250', 'KGM'),
      sent('attr_date', '2026-12-25'),
      sent('attr_boolean', false),
      sent('attr_enumerated', 'v1'),
    ]);

    expect(await currentValues(id)).toEqual({
      attr_a: 'x',
      attr_decimal: '-1.25',
      attr_date: '2026-12-25',
      attr_boolean: false,
      attr_enumerated: 'v1',
    });
    expect((await storedRows(id)).map((row) => row.subjectVersion)).toEqual([1, 1, 1, 1, 1]);
  });

  it('#1458 TC2 keeps the first row when a second save changes the value', async () => {
    const id = await savedItemId([sent('attr_a', 'x')]);

    await saveValues(id, 1, [sent('attr_a', 'y')]);

    expect(await currentValues(id)).toEqual({ attr_a: 'y' });
    expect(await storedRows(id)).toMatchObject([
      { subjectVersion: 1, valueText: 'x' },
      { subjectVersion: 2, valueText: 'y' },
    ]);
  });

  it('#1458 TC3 adds a clearing row, and the item then has no value', async () => {
    const id = await savedItemId([sent('attr_decimal', '2', 'KGM')]);

    await saveValues(id, 1, [sent('attr_decimal', null)]);

    expect(await currentValues(id)).toEqual({});
    expect(await storedRows(id)).toMatchObject([
      { cleared: false },
      { cleared: true, valueType: 'decimal', valueDecimal: null, valueUnit: null },
    ]);
  });

  it('#1458 TC4 lists every value that does not fit its definition in one answer', async () => {
    const refusals = await refusedFields(
      createItem(writeWithDefinitions(), {
        ...newItem,
        attributes: [
          sent('attr_unknown', 'x'),
          sent('attr_variant', 'x'),
          sent('attr_decimal', '12'),
          sent('attr_count', '1.5', 'H87'),
          sent('attr_enumerated', 'v2'),
          sent('attr_date', '0000-01-01'),
          sent('attr_boolean', 'yes'),
          sent('attr_a', true),
        ],
      }),
    );

    expect(refusals).toEqual([
      { field: 'attributes[0].code', message: 'Attribute "attr_unknown" is not defined.' },
      {
        field: 'attributes[1].code',
        message: 'Attribute "attr_variant" does not apply to this item.',
      },
      {
        field: 'attributes[2].unit',
        message: 'Attribute "attr_decimal" is measured in KGM, but no unit was sent.',
      },
      {
        field: 'attributes[3].value',
        message: 'Attribute "attr_count" takes at most 0 decimal places, but "1.5" was sent.',
      },
      {
        field: 'attributes[4].value',
        message: 'Attribute "attr_enumerated" takes one of its listed values, but "v2" was sent.',
      },
      {
        field: 'attributes[5].value',
        message: 'Attribute "attr_date" takes a date as YYYY-MM-DD, but "0000-01-01" was sent.',
      },
      {
        field: 'attributes[6].value',
        message: 'Attribute "attr_boolean" takes true or false, but "yes" was sent.',
      },
      {
        field: 'attributes[7].value',
        message: 'Attribute "attr_a" takes a text value, but "true" was sent.',
      },
    ]);
    expect(await countItems(admin())).toBe(0);
  });

  it('#1458 TC4 refuses another unit, and a unit on a value that has none', async () => {
    const id = await savedItemId();

    const refusals = await refusedFields(
      saveValues(id, 1, [sent('attr_decimal', '12', 'GRM'), sent('attr_a', '12', 'KGM')]),
    );

    expect(refusals).toEqual([
      {
        field: 'attributes[0].unit',
        message: 'Attribute "attr_decimal" is measured in KGM, but "GRM" was sent.',
      },
      {
        field: 'attributes[1].unit',
        message: 'Attribute "attr_a" has no unit, but "KGM" was sent.',
      },
    ]);
    expect(await storedRows(id)).toEqual([]);
  });

  it('#1458 TC4 refuses a decimal sent as a JavaScript number', async () => {
    const id = await savedItemId();

    const refusals = await refusedFields(
      saveValues(id, 1, [{ code: 'attr_decimal', value: 1.25, unit: 'KGM' }]),
    );

    expect(refusals.map((refusal) => refusal.field)).toEqual(['attributes[0].value']);
  });

  it('#1458 TC5 lets one of two saves at the same version win, and the other stores no value', async () => {
    const id = await savedItemId();

    const saves = await Promise.allSettled([
      saveValues(id, 1, [sent('attr_a', 'x')]),
      saveValues(id, 1, [sent('attr_a', 'y')]),
    ]);

    const refused = saves.filter((save) => save.status === 'rejected');
    expect(refused).toMatchObject([{ reason: { code: 'WRITE-003' } }]);
    expect(await storedRows(id)).toHaveLength(1);
  });

  it('#1458 TC6 audits each changed value with its before and after', async () => {
    const id = await savedItemId([sent('attr_a', 'x'), sent('attr_decimal', '1.50', 'KGM')]);

    await saveValues(id, 1, [
      sent('attr_a', 'x'),
      sent('attr_decimal', '2', 'KGM'),
      sent('attr_boolean', true),
    ]);
    await saveValues(id, 2, [sent('attr_decimal', null)]);

    expect(await auditOf(id, 'attribute_attr_a')).toEqual([{ before: null, after: 'x' }]);
    expect(await auditOf(id, 'attribute_attr_boolean')).toEqual([{ before: null, after: true }]);
    expect(await auditOf(id, 'attribute_attr_decimal')).toEqual([
      { before: '2 KGM', after: null },
      { before: '1.5 KGM', after: '2 KGM' },
      { before: null, after: '1.5 KGM' },
    ]);
  });

  it('#1458 TC7 saves an item without values when the host supplies no definitions', async () => {
    const created = await createItem(write(), { ...newItem, attributes: [] });
    const updated = await updateItem(write(), created.data.id, {
      name: 'Item two',
      active: true,
      version: 1,
    });

    expect(updated.data).toMatchObject({ name: 'Item two', version: 2 });
    expect(await storedRows(created.data.id)).toEqual([]);
  });

  it('#1458 TC7 refuses a value when the host supplies no definitions, naming them', async () => {
    await expect(
      createItem(write(), { ...newItem, attributes: [sent('attr_a', 'x')] }),
    ).rejects.toThrow('the host supplied no `definitions`');
    expect(await countItems(admin())).toBe(0);
  });

  it('#1458 TC8 raises the version once when the name and a value change together', async () => {
    const id = await savedItemId();

    const updated = await updateItem(writeWithDefinitions(), id, {
      name: 'Item two',
      active: true,
      attributes: [sent('attr_a', 'x')],
      version: 1,
    });

    expect(updated.data).toMatchObject({ name: 'Item two', version: 2 });
  });

  it('#1458 TC9 stores the reason on the value and shows it in the audit entry', async () => {
    const id = await savedItemId();

    await saveValues(id, 1, [
      { ...sent('attr_a', 'x'), reason: 'Supplier sheet corrected' },
      { ...sent('attr_boolean', true), reason: ' ' },
    ]);

    expect(await storedRows(id)).toMatchObject([
      { attributeCode: 'attr_a', reason: 'Supplier sheet corrected' },
      { attributeCode: 'attr_boolean', reason: null },
    ]);
    expect(await auditOf(id, 'reason_for_attr_a')).toEqual([
      { before: null, after: 'Supplier sheet corrected' },
    ]);
    expect(await auditOf(id, 'reason_for_attr_boolean')).toEqual([]);
  });
});
