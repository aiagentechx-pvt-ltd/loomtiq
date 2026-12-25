import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  inventoryReadLimits,
  itemAttributeValueTypes,
  itemMasterLimits,
  itemRoundModes,
  masterPartyLimits,
  masterPartyRoles,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';

/** Postgres schema master_data. Items, their variants and parties. */
export const masterData = moduleSchema('master_data');

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
function checkInList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/** Keeps a code unique in its tenant, ignoring case. */
export const ITEM_CODE_INDEX = 'item_tenant_code_lower_uidx';

/** The shape of a code from the pack, such as an attribute code or an item class (`domain/pack.ts`). */
const packCodePattern = sql.raw(`'^[a-z0-9][a-z0-9_]{0,${itemMasterLimits.codeLength - 1}}$'`);

/** The shape of a unit code beside a quantity (`quantitySchema`). */
const unitCodeShape = sql.raw(`'^[A-Za-z0-9]{1,${inventoryReadLimits.unitCodeLength}}$'`);

/**
 * An item shared by every branch. `base_unit_id` names `reference.unit_of_measure`.
 * It is a checked id, not a foreign key: a module's migration role has no
 * REFERENCES privilege on another module's schema. The write path (MD-T01b)
 * confirms the unit through `@loomtiq/reference` before it stores it.
 */
export const item = masterData.table(
  'item',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** Owner: reference.unit_of_measure.id. Checked by the write path, not a foreign key. */
    baseUnitId: uuid('base_unit_id').notNull(),
    baseDecimals: integer('base_decimals').notNull(),
    roundMode: text('round_mode').notNull().default('half-up'),
    active: boolean('active').notNull().default(true),
    /** The item's one class from the pack topic `item-classes`; null when it has none (ADR-0036 D3). */
    itemClass: text('item_class'),
  },
  (table) => [
    unique('item_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex(ITEM_CODE_INDEX).on(table.tenantId, sql`lower(${table.code})`),
    check(
      'item_code_len_chk',
      sql`char_length(${table.code}) between 1 and ${sql.raw(String(itemMasterLimits.codeLength))}`,
    ),
    check(
      'item_name_len_chk',
      sql`char_length(btrim(${table.name})) between 1 and ${sql.raw(String(itemMasterLimits.nameLength))}`,
    ),
    check(
      'item_base_decimals_chk',
      sql`${table.baseDecimals} between 0 and ${sql.raw(String(itemMasterLimits.baseDecimalsMax))}`,
    ),
    check('item_round_mode_chk', checkInList(sql`${table.roundMode}`, itemRoundModes)),
    check(
      'item_item_class_chk',
      sql`${table.itemClass} is null or ${table.itemClass} ~ ${packCodePattern}`,
    ),
  ],
);

/** A sellable or stockable form of one item (code, label, optional SKU and GTIN). */
export const itemVariant = masterData.table(
  'item_variant',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    itemId: uuid('item_id').notNull(),
    code: text('code').notNull(),
    label: text('label').notNull(),
    sku: text('sku'),
    gtin: text('gtin'),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('item_variant_tenant_id_uk').on(table.tenantId, table.id),
    unique('item_variant_tenant_item_id_uk').on(table.tenantId, table.itemId, table.id),
    foreignKey({
      name: 'item_variant_item_fk',
      columns: [table.tenantId, table.itemId],
      foreignColumns: [item.tenantId, item.id],
    }).onDelete('restrict'),
    uniqueIndex('item_variant_tenant_item_code_lower_uidx').on(
      table.tenantId,
      table.itemId,
      sql`lower(${table.code})`,
    ),
    uniqueIndex('item_variant_tenant_gtin_uidx')
      .on(table.tenantId, table.gtin)
      .where(sql`${table.gtin} is not null`),
    index('item_variant_tenant_sku_idx').on(table.tenantId, table.sku),
    check(
      'item_variant_code_len_chk',
      sql`char_length(${table.code}) between 1 and ${sql.raw(String(itemMasterLimits.codeLength))}`,
    ),
    check(
      'item_variant_label_len_chk',
      sql`char_length(btrim(${table.label})) between 1 and ${sql.raw(String(itemMasterLimits.nameLength))}`,
    ),
    check(
      'item_variant_sku_len_chk',
      sql`${table.sku} is null or char_length(${table.sku}) between 1 and ${sql.raw(String(itemMasterLimits.skuLength))}`,
    ),
    check(
      'item_variant_gtin_chk',
      sql`${table.gtin} is null or ${table.gtin} ~ '^([0-9]{8}|[0-9]{12,14})$'`,
    ),
  ],
);

interface AttributeValueColumns {
  cleared: SQLWrapper;
  valueType: SQLWrapper;
  valueText: SQLWrapper;
  valueDecimal: SQLWrapper;
  valueUnit: SQLWrapper;
  valueDate: SQLWrapper;
  valueBool: SQLWrapper;
}

/**
 * A cleared row holds no value; any other row holds exactly the one its type names. Text and
 * enumerated share `value_text`, and a decimal is the number and its unit.
 */
function attributeValueColumnsMatch(table: AttributeValueColumns): SQL {
  const filled = sql`num_nonnulls(${table.valueText}, ${table.valueDecimal}, ${table.valueUnit}, ${table.valueDate}, ${table.valueBool})`;
  return sql`case
    when ${table.cleared} then ${filled} = 0
    when ${table.valueType} = 'decimal' then ${filled} = 2 and ${table.valueDecimal} is not null and ${table.valueUnit} is not null
    when ${table.valueType} = 'date' then ${filled} = 1 and ${table.valueDate} is not null
    when ${table.valueType} = 'boolean' then ${filled} = 1 and ${table.valueBool} is not null
    else ${filled} = 1 and ${table.valueText} is not null
  end`;
}

/**
 * One attribute value of an item, or of a variant when `variant_id` is set (ADR-0036 D2).
 * Append-only: a change is a new row with a higher `subject_version`, and clearing a value is a row
 * with `cleared` set.
 */
export const attributeValue = masterData.table(
  'attribute_value',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    itemId: uuid('item_id').notNull(),
    variantId: uuid('variant_id'),
    attributeCode: text('attribute_code').notNull(),
    /** The version of the item, or of the variant, that the save produced. */
    subjectVersion: integer('subject_version').notNull(),
    valueType: text('value_type').notNull(),
    cleared: boolean('cleared').notNull().default(false),
    valueText: text('value_text'),
    valueDecimal: quantityColumn('value_decimal'),
    valueUnit: text('value_unit'),
    valueDate: date('value_date', { mode: 'string' }),
    valueBool: boolean('value_bool'),
    reason: text('reason'),
  },
  (table) => [
    foreignKey({
      name: 'attribute_value_item_fk',
      columns: [table.tenantId, table.itemId],
      foreignColumns: [item.tenantId, item.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'attribute_value_variant_fk',
      columns: [table.tenantId, table.itemId, table.variantId],
      foreignColumns: [itemVariant.tenantId, itemVariant.itemId, itemVariant.id],
    }).onDelete('restrict'),
    uniqueIndex('attribute_value_item_version_uidx')
      .on(table.tenantId, table.itemId, table.attributeCode, table.subjectVersion)
      .where(sql`${table.variantId} is null`),
    uniqueIndex('attribute_value_variant_version_uidx')
      .on(table.tenantId, table.variantId, table.attributeCode, table.subjectVersion)
      .where(sql`${table.variantId} is not null`),
    /** Finds the item's and its variants' values together. */
    index('attribute_value_tenant_item_idx').on(table.tenantId, table.itemId),
    check('attribute_value_code_chk', sql`${table.attributeCode} ~ ${packCodePattern}`),
    check(
      'attribute_value_type_chk',
      checkInList(sql`${table.valueType}`, itemAttributeValueTypes),
    ),
    check('attribute_value_columns_chk', attributeValueColumnsMatch(table)),
    // The reads parse a stored value with the contract, so the table takes no text or unit it refuses.
    check(
      'attribute_value_text_len_chk',
      sql`${table.valueText} is null or (${table.valueText} ~ '[^[:space:]]' and char_length(${table.valueText}) <= ${sql.raw(String(itemMasterLimits.attributeTextLength))})`,
    ),
    check(
      'attribute_value_unit_chk',
      sql`${table.valueUnit} is null or ${table.valueUnit} ~ ${unitCodeShape}`,
    ),
    check('attribute_value_version_chk', sql`${table.subjectVersion} >= 1`),
    check(
      'attribute_value_reason_len_chk',
      sql`${table.reason} is null or char_length(${table.reason}) <= ${sql.raw(String(itemMasterLimits.attributeReasonLength))}`,
    ),
  ],
);

/**
 * A business partner shared by every branch. One role per party for now
 * (`supplier`); ADR-0025 plans separate role rows.
 */
export const party = masterData.table(
  'party',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    role: text('role').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('party_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex('party_tenant_code_lower_uidx').on(table.tenantId, sql`lower(${table.code})`),
    check(
      'party_code_len_chk',
      sql`char_length(${table.code}) between 1 and ${sql.raw(String(masterPartyLimits.codeLength))}`,
    ),
    check(
      'party_name_len_chk',
      sql`char_length(btrim(${table.name})) between 1 and ${sql.raw(String(masterPartyLimits.nameLength))}`,
    ),
    check('party_role_chk', checkInList(sql`${table.role}`, masterPartyRoles)),
  ],
);
