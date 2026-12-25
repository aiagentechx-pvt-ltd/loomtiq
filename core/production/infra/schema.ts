import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { inventoryCommandLimits, inventoryReadLimits } from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import {
  linkRules,
  MAX_STAGE_LENGTH,
  recipeBases,
  recipeOutputRoles,
  recipeVersionStatuses,
} from '../domain/recipe';

/**
 * Postgres schema production: recipes and the orders made from them.
 * Ids of other modules (item, variant) are checked ids, not foreign keys.
 */
export const production = moduleSchema('production');

const UNIT_CODE_PATTERN = `^[A-Za-z0-9]{1,${inventoryReadLimits.unitCodeLength}}$`;
const ATTRIBUTE_KEY_PATTERN = `^[a-z0-9_]{1,${inventoryCommandLimits.codeLength}}$`;

/** CHECK `column in ('a', 'b')` from a list of ours, never user input. */
function inList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/** True for null too, so a column that may be empty needs no check of its own. */
const isUnitCode = (column: SQL) => sql`${column} ~ ${sql.raw(`'${UNIT_CODE_PATTERN}'`)}`;

/** One per output item and variant: an order finds the recipe by them. */
export const recipe = production.table(
  'recipe',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    outputItemId: uuid('output_item_id').notNull(),
    outputVariantId: uuid('output_variant_id'),
  },
  (table) => [
    unique('recipe_tenant_id_uk').on(table.tenantId, table.id),
    unique('recipe_output_uk')
      .on(table.tenantId, table.outputItemId, table.outputVariantId)
      .nullsNotDistinct(),
  ],
);

/**
 * One version of a recipe, on one basis. By quantity it has a base batch that its lines are for; by
 * percentage it has only the unit of the batch. `created_by` is the author, who cannot publish it.
 * A draft may change; a published or retired version keeps its lines and outputs for good. The
 * database does not enforce that: the recipe repository will (#1495).
 */
export const recipeVersion = production.table(
  'recipe_version',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    recipeId: uuid('recipe_id').notNull(),
    versionNumber: integer('version_number').notNull(),
    basis: text('basis').notNull(),
    status: text('status').notNull(),
    /** Null by percentage. */
    batchQuantity: quantityColumn('batch_quantity'),
    batchUnit: text('batch_unit').notNull(),
    /** Kept as text, so a read shows the author without a lookup. */
    createdByName: text('created_by_name').notNull(),
  },
  (table) => [
    unique('recipe_version_number_uk').on(table.tenantId, table.recipeId, table.versionNumber),
    unique('recipe_version_tenant_id_uk').on(table.tenantId, table.id),
    /** What lines and outputs point at, so that each has the basis of its version. */
    unique('recipe_version_tenant_id_basis_uk').on(table.tenantId, table.id, table.basis),
    index('recipe_version_status_idx').on(table.tenantId, table.status),
    foreignKey({
      name: 'recipe_version_recipe_fk',
      columns: [table.tenantId, table.recipeId],
      foreignColumns: [recipe.tenantId, recipe.id],
    }).onDelete('restrict'),
    check('recipe_version_number_chk', sql`${table.versionNumber} >= 1`),
    check('recipe_version_basis_chk', inList(sql`${table.basis}`, recipeBases)),
    check('recipe_version_status_chk', inList(sql`${table.status}`, recipeVersionStatuses)),
    check(
      'recipe_version_batch_chk',
      sql`(${table.basis} = 'by_quantity') = (${table.batchQuantity} is not null)`,
    ),
    check('recipe_version_batch_quantity_chk', sql`${table.batchQuantity} > 0`),
    check('recipe_version_batch_unit_chk', isUnitCode(sql`${table.batchUnit}`)),
  ],
);

/** A material of a version: a quantity for its base batch, or a percentage of any batch. */
export const recipeLine = production.table(
  'recipe_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    recipeVersionId: uuid('recipe_version_id').notNull(),
    basis: text('basis').notNull(),
    lineNumber: integer('line_number').notNull(),
    itemId: uuid('item_id').notNull(),
    variantId: uuid('variant_id'),
    stage: text('stage'),
    quantityValue: quantityColumn('quantity_value'),
    quantityUnit: text('quantity_unit'),
    percentage: quantityColumn('percentage'),
    /** Takes the rounding difference when a version by percentage is scaled. */
    isBalance: boolean('is_balance').notNull().default(false),
    /** How far the total dispensed may fall below or go above the line, in percent of the line. */
    underPercent: quantityColumn('under_percent').notNull(),
    overPercent: quantityColumn('over_percent').notNull(),
    /** The code of a lot attribute in inventory. */
    linkAttributeKey: text('link_attribute_key'),
    linkRule: text('link_rule'),
  },
  (table) => [
    unique('recipe_line_number_uk').on(table.tenantId, table.recipeVersionId, table.lineNumber),
    uniqueIndex('recipe_line_balance_uidx')
      .on(table.tenantId, table.recipeVersionId)
      .where(sql`${table.isBalance}`),
    foreignKey({
      name: 'recipe_line_version_fk',
      columns: [table.tenantId, table.recipeVersionId, table.basis],
      foreignColumns: [recipeVersion.tenantId, recipeVersion.id, recipeVersion.basis],
    }).onDelete('restrict'),
    check('recipe_line_number_chk', sql`${table.lineNumber} >= 1`),
    check(
      'recipe_line_basis_chk',
      sql`(${table.basis} = 'by_quantity' and ${table.quantityValue} is not null and ${table.quantityUnit} is not null and ${table.percentage} is null and not ${table.isBalance}) or (${table.basis} = 'by_percentage' and ${table.percentage} is not null and ${table.quantityValue} is null and ${table.quantityUnit} is null)`,
    ),
    check('recipe_line_quantity_chk', sql`${table.quantityValue} > 0`),
    check('recipe_line_quantity_unit_chk', isUnitCode(sql`${table.quantityUnit}`)),
    check(
      'recipe_line_percentage_chk',
      sql`${table.percentage} > 0 and ${table.percentage} <= 100`,
    ),
    check(
      'recipe_line_tolerance_chk',
      sql`${table.underPercent} between 0 and 100 and ${table.overPercent} >= 0`,
    ),
    check(
      'recipe_line_stage_chk',
      sql`char_length(${table.stage}) between 1 and ${sql.raw(String(MAX_STAGE_LENGTH))}`,
    ),
    check(
      'recipe_line_link_chk',
      sql`(${table.linkAttributeKey} is null) = (${table.linkRule} is null)`,
    ),
    check(
      'recipe_line_link_attribute_key_chk',
      sql`${table.linkAttributeKey} ~ ${sql.raw(`'${ATTRIBUTE_KEY_PATTERN}'`)}`,
    ),
    check('recipe_line_link_rule_chk', inList(sql`${table.linkRule}`, linkRules)),
  ],
);

/**
 * What a version brings in, with what is expected of it: a percentage of the batch, or a quantity
 * for the base batch, which only a version by quantity has.
 */
export const recipeOutput = production.table(
  'recipe_output',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    recipeVersionId: uuid('recipe_version_id').notNull(),
    basis: text('basis').notNull(),
    outputNumber: integer('output_number').notNull(),
    role: text('role').notNull(),
    itemId: uuid('item_id').notNull(),
    variantId: uuid('variant_id'),
    expectedPercent: quantityColumn('expected_percent'),
    expectedValue: quantityColumn('expected_value'),
    expectedUnit: text('expected_unit'),
  },
  (table) => [
    unique('recipe_output_number_uk').on(table.tenantId, table.recipeVersionId, table.outputNumber),
    unique('recipe_output_item_uk')
      .on(table.tenantId, table.recipeVersionId, table.itemId, table.variantId)
      .nullsNotDistinct(),
    uniqueIndex('recipe_output_main_uidx')
      .on(table.tenantId, table.recipeVersionId)
      .where(sql`${table.role} = 'main'`),
    foreignKey({
      name: 'recipe_output_version_fk',
      columns: [table.tenantId, table.recipeVersionId, table.basis],
      foreignColumns: [recipeVersion.tenantId, recipeVersion.id, recipeVersion.basis],
    }).onDelete('restrict'),
    check('recipe_output_number_chk', sql`${table.outputNumber} >= 1`),
    check('recipe_output_role_chk', inList(sql`${table.role}`, recipeOutputRoles)),
    check(
      'recipe_output_expected_chk',
      sql`(${table.expectedPercent} is not null and ${table.expectedValue} is null and ${table.expectedUnit} is null) or (${table.basis} = 'by_quantity' and ${table.expectedPercent} is null and ${table.expectedValue} is not null and ${table.expectedUnit} is not null)`,
    ),
    check('recipe_output_expected_percent_chk', sql`${table.expectedPercent} > 0`),
    check('recipe_output_expected_value_chk', sql`${table.expectedValue} > 0`),
    check('recipe_output_expected_unit_chk', isUnitCode(sql`${table.expectedUnit}`)),
  ],
);
