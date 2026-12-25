import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  countingDatabase,
  defineAppendOnlyTenantIsolation,
  expectPostgres,
  type SeededUser,
} from '@loomtiq/testing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import {
  appendAttributeValues,
  findCurrentValues,
  type AttributeValueToAppend,
} from '../../infra/attribute-value-repository';
import { findItem, insertItem, insertVariant } from '../../infra/item-repository';
import { attributeValue, item } from '../../infra/schema';
import { admin, database } from './helpers';

const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';
const NO_PRIVILEGE = '42501';

function stampOf(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
}

async function storeItem(tx: AppDatabase, user: SeededUser): Promise<string> {
  const id = uuidv7();
  await insertItem(tx, {
    id,
    code: `ITEM-${id.slice(-12)}`,
    name: 'Item',
    baseUnitId: uuidv7(),
    baseDecimals: 0,
    roundMode: 'half-up',
    stamp: stampOf(user),
  });
  return id;
}

async function storeVariant(tx: AppDatabase, user: SeededUser, itemId: string): Promise<string> {
  const id = uuidv7();
  await insertVariant(tx, {
    id,
    itemId,
    code: `V-${id.slice(-12)}`,
    label: 'Variant',
    sku: null,
    gtin: null,
    stamp: stampOf(user),
  });
  return id;
}

async function storeItemWithVariant(
  tx: AppDatabase,
  user: SeededUser,
): Promise<{ itemId: string; variantId: string }> {
  const itemId = await storeItem(tx, user);
  return { itemId, variantId: await storeVariant(tx, user, itemId) };
}

const emptyColumns = {
  valueText: null,
  valueDecimal: null,
  valueUnit: null,
  valueDate: null,
  valueBool: null,
};

function textValue(
  itemId: string,
  changes: Partial<AttributeValueToAppend> = {},
): AttributeValueToAppend {
  return {
    itemId,
    variantId: null,
    attributeCode: 'attr_a',
    subjectVersion: 1,
    valueType: 'text',
    cleared: false,
    ...emptyColumns,
    valueText: 'x',
    reason: null,
    ...changes,
  };
}

function storedRow(user: SeededUser, tenantId: string, itemId: string) {
  return { id: uuidv7(), ...stampInsert({ ...stampOf(user), tenantId }), ...textValue(itemId) };
}

defineAppendOnlyTenantIsolation({
  name: '#1455 TC1 master_data.attribute_value',
  schema: 'master_data',
  table: 'attribute_value',
  ownership: 'tenant',
  insertOwn: async (tx, tenant) => {
    const user = tenant.users.corporate;
    const row = storedRow(user, tenant.id, await storeItem(tx, user));
    await tx.insert(attributeValue).values(row);
    return row.id;
  },
  readById: async (tx, id) =>
    (await tx.select().from(attributeValue).where(eq(attributeValue.id, id)))[0] ?? null,
  attemptUpdateById: (tx, id) =>
    tx.update(attributeValue).set({ valueText: 'changed' }).where(eq(attributeValue.id, id)),
  insertForeign: async (tx, actor, victim) => {
    await tx.insert(attributeValue).values(storedRow(actor.users.corporate, victim.id, uuidv7()));
  },
});

describe('master-data attribute values', () => {
  const asAdmin = <Result>(run: (tx: AppDatabase) => Promise<Result>): Promise<Result> =>
    asUser(database, admin(), run);
  const append = (rows: readonly AttributeValueToAppend[]): Promise<void> =>
    asAdmin((tx) => appendAttributeValues(tx, stampOf(admin()), rows));

  beforeEach(async () => {
    await database.reset();
  });

  it('#1455 TC2 lets the application add a value, and refuses to change or delete it', async () => {
    const itemId = await asAdmin((tx) => storeItem(tx, admin()));
    await append([textValue(itemId, { reason: 'First entry' })]);

    const stored = await asAdmin((tx) => tx.select().from(attributeValue));
    expect(stored).toMatchObject([
      { itemId, valueText: 'x', reason: 'First entry', createdBy: admin().id },
    ]);
    await expectPostgres(NO_PRIVILEGE, () =>
      asAdmin((tx) => tx.update(attributeValue).set({ valueText: 'y' })),
    );
    await expectPostgres(NO_PRIVILEGE, () => asAdmin((tx) => tx.delete(attributeValue)));
  });

  const misfits: [string, Partial<AttributeValueToAppend>][] = [
    ['a decimal without a unit', { valueType: 'decimal', valueText: null, valueDecimal: '1.5' }],
    ['a unit without a number', { valueType: 'decimal', valueText: null, valueUnit: 'KGM' }],
    ['two values at once', { valueBool: true }],
    ['a text stored as a date', { valueText: null, valueDate: '2026-12-25' }],
    ['a boolean stored as text', { valueType: 'boolean' }],
    ['no value that is not cleared', { valueText: null }],
    ['a cleared row with a value', { cleared: true }],
    ['a code with a capital letter', { attributeCode: 'Attr_a' }],
    ['an empty text', { valueText: '' }],
    ['a text of spaces only', { valueText: '   ' }],
    ['a text of 1001 characters', { valueText: 'x'.repeat(1001) }],
    [
      'a unit with an underscore',
      { valueType: 'decimal', valueText: null, valueDecimal: '1.5', valueUnit: 'kg_x' },
    ],
    [
      'a unit of 11 characters',
      { valueType: 'decimal', valueText: null, valueDecimal: '1.5', valueUnit: 'k'.repeat(11) },
    ],
    ['a reason of 201 characters', { reason: 'r'.repeat(201) }],
  ];

  it.each(misfits)('#1455 TC3 refuses %s', async (_name, changes) => {
    const itemId = await asAdmin((tx) => storeItem(tx, admin()));

    await expectPostgres(CHECK_VIOLATION, () => append([textValue(itemId, changes)]));
  });

  it("#1455 TC4 refuses a second value of an item's code and version, and takes a higher version", async () => {
    const itemId = await asAdmin((tx) => storeItem(tx, admin()));
    await append([textValue(itemId)]);

    await expectPostgres(UNIQUE_VIOLATION, () => append([textValue(itemId)]));
    await append([textValue(itemId, { subjectVersion: 2 })]);
  });

  it("#1455 TC4 refuses a second value of a variant's code and version, and takes a higher version", async () => {
    const { itemId, variantId } = await asAdmin((tx) => storeItemWithVariant(tx, admin()));
    await append([textValue(itemId), textValue(itemId, { variantId })]);

    await expectPostgres(UNIQUE_VIOLATION, () => append([textValue(itemId, { variantId })]));
    await append([textValue(itemId, { variantId, subjectVersion: 2 })]);
  });

  it('#1455 TC4 refuses a value that names a variant of another item', async () => {
    const { variantId } = await asAdmin((tx) => storeItemWithVariant(tx, admin()));
    const otherItemId = await asAdmin((tx) => storeItem(tx, admin()));

    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      append([textValue(otherItemId, { variantId })]),
    );
  });

  it('#1455 TC5 reads the newest value of each item and variant, and none that was cleared', async () => {
    const { itemId, variantId } = await asAdmin((tx) => storeItemWithVariant(tx, admin()));
    await append([
      textValue(itemId, { subjectVersion: 2, valueText: 'newest' }),
      textValue(itemId, { subjectVersion: 1, valueText: 'older' }),
      textValue(itemId, { attributeCode: 'attr_b', subjectVersion: 1 }),
      textValue(itemId, {
        attributeCode: 'attr_b',
        subjectVersion: 2,
        cleared: true,
        valueText: null,
      }),
      textValue(itemId, { variantId, valueText: 'own' }),
    ]);

    const current = await asAdmin((tx) => findCurrentValues(tx, [itemId]));

    expect(current).toEqual([
      {
        itemId,
        variantId,
        attribute: { code: 'attr_a', valueType: 'text', value: 'own', unit: null, from: 'variant' },
      },
      {
        itemId,
        variantId: null,
        attribute: { code: 'attr_a', valueType: 'text', value: 'newest', unit: null, from: 'item' },
      },
    ]);
  });

  it('#1455 TC5 reads each type as the contract has it', async () => {
    const itemId = await asAdmin((tx) => storeItem(tx, admin()));
    const typed: Partial<AttributeValueToAppend>[] = [
      { valueType: 'boolean', ...emptyColumns, valueBool: false },
      { valueType: 'date', ...emptyColumns, valueDate: '2026-12-25' },
      { valueType: 'decimal', ...emptyColumns, valueDecimal: '-18.5', valueUnit: 'CEL' },
      { valueType: 'enumerated', ...emptyColumns, valueText: 'v1' },
    ];
    await append(
      typed.map((changes, index) =>
        textValue(itemId, { attributeCode: `attr_${index}`, ...changes }),
      ),
    );

    const current = await asAdmin((tx) => findCurrentValues(tx, [itemId]));

    expect(current.map(({ attribute }) => [attribute.value, attribute.unit])).toEqual([
      [false, null],
      ['2026-12-25', null],
      ['-18.5', 'CEL'],
      ['v1', null],
    ]);
  });

  it.each([1, 40])('#1455 TC5 reads the values of %i item(s) in one statement', async (count) => {
    const itemIds = await asAdmin(async (tx) => {
      const stored: string[] = [];
      for (let index = 0; index < count; index += 1) {
        stored.push(await storeItem(tx, admin()));
      }
      return stored;
    });
    await append(itemIds.map((itemId) => textValue(itemId)));
    const counting = countingDatabase(database.appUrl, 1);
    const { tenantId, id: userId, assignment } = admin();

    try {
      const read = await withScopedTransaction(
        counting.db,
        { tenantId, userId, assignment },
        database.resolver,
        async (tx) => {
          counting.reset();
          const values = await findCurrentValues(tx, itemIds);
          return { values, statements: counting.statements() };
        },
      );
      expect(read.values).toHaveLength(count);
      expect(read.statements).toBe(1);
    } finally {
      await counting.end();
    }
  });

  it('#1455 TC6 reads an item stored without a class as unclassified', async () => {
    const itemId = await asAdmin((tx) => storeItem(tx, admin()));

    expect(await asAdmin((tx) => findItem(tx, itemId))).toMatchObject({ itemClass: null });
  });

  it('#1455 TC6 refuses an item class that is not shaped like a pack code', async () => {
    const itemId = await asAdmin((tx) => storeItem(tx, admin()));

    await expectPostgres(CHECK_VIOLATION, () =>
      asAdmin((tx) => tx.update(item).set({ itemClass: 'Class A' }).where(eq(item.id, itemId))),
    );
  });
});
