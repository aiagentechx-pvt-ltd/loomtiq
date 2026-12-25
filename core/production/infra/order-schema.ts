import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { inventoryCommandLimits } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { orderStatuses } from '../domain/order';
import { linkRules } from '../domain/recipe';
import { inList, isCode, isStage, isUnitCode } from './column-checks';
import { production, recipeVersion } from './schema';

/**
 * A scaled figure before it is rounded, as an exact decimal string. A percentage of a quantity has
 * up to 14 decimals: six of each, and two of the division by 100. A quantity divided by its base
 * batch may never end, and is cut here.
 */
const exactFigureColumn = (name: string) =>
  numeric(name, { precision: 28, scale: 14, mode: 'string' });

/**
 * This much of one item, made at one production place from one recipe version. The item, the
 * variant, the place and the material request are checked ids of other modules, not foreign keys.
 */
export const productionOrder = production.table(
  'production_order',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    /** Taken at release. Null on a draft, and on an order cancelled while it was one. */
    number: text('number'),
    status: text('status').notNull(),
    itemId: uuid('item_id').notNull(),
    variantId: uuid('variant_id'),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
    productionPlaceId: uuid('production_place_id').notNull(),
    neededBy: date('needed_by', { mode: 'string' }).notNull(),
    recipeVersionId: uuid('recipe_version_id').notNull(),
    /** Null until the release, and when no line asks for stock. */
    materialRequestId: uuid('material_request_id'),
  },
  (table) => [
    unique('production_order_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('production_order_number_uk').on(table.tenantId, table.number),
    index('production_order_status_idx').on(
      table.tenantId,
      table.branchId,
      table.status,
      table.neededBy,
    ),
    foreignKey({
      name: 'production_order_recipe_version_fk',
      columns: [table.tenantId, table.recipeVersionId],
      foreignColumns: [recipeVersion.tenantId, recipeVersion.id],
    }).onDelete('restrict'),
    check('production_order_status_chk', inList(sql`${table.status}`, orderStatuses)),
    check(
      'production_order_number_chk',
      sql`case ${table.status} when 'draft' then ${table.number} is null when 'cancelled' then true else ${table.number} is not null end`,
    ),
    check(
      'production_order_number_length_chk',
      sql`char_length(${table.number}) between 1 and ${sql.raw(String(inventoryCommandLimits.referenceLength))}`,
    ),
    check('production_order_quantity_chk', sql`${table.quantityValue} > 0`),
    check('production_order_quantity_unit_chk', isUnitCode(sql`${table.quantityUnit}`)),
  ],
);

/**
 * A material of a released order: its own copy of a recipe line, scaled, or an extra line beyond the
 * recipe. A later recipe version never changes it, and only the finish is written afterwards. The
 * database does not enforce that: the order repository will (#1500).
 */
export const productionOrderLine = production.table(
  'production_order_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    orderId: uuid('order_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    /** The packed output whose own recipe the line comes from. Its row comes with #1491. */
    packedOutputNumber: integer('packed_output_number'),
    itemId: uuid('item_id').notNull(),
    variantId: uuid('variant_id'),
    stage: text('stage'),
    /** Beyond the recipe, with a code from the pack's reasons. */
    isExtra: boolean('is_extra').notNull().default(false),
    extraReasonCode: text('extra_reason_code'),
    /** Before rounding, in the unit the recipe states the line in; by percentage, that of the order. */
    exactValue: exactFigureColumn('exact_value').notNull(),
    exactUnit: text('exact_unit').notNull(),
    /** In the base unit, with the residue if the line takes it. Null on a linked line. */
    roundedValue: quantityColumn('rounded_value'),
    baseUnit: text('base_unit').notNull(),
    /** What this line takes, in the unit of the order; below zero when it gives some up. One line has it. */
    residueValue: exactFigureColumn('residue_value'),
    residueUnit: text('residue_unit'),
    /** The limits of the recipe line, in percent of the rounded quantity. A linked line is not judged. */
    underPercent: quantityColumn('under_percent').notNull(),
    overPercent: quantityColumn('over_percent').notNull(),
    /** On a linked line: the lot attribute that links the two units, by its code in inventory. */
    linkAttributeKey: text('link_attribute_key'),
    linkRule: text('link_rule'),
    finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
    finishedById: uuid('finished_by_id'),
    finishedByName: text('finished_by_name'),
  },
  (table) => [
    unique('production_order_line_order_id_uk').on(
      table.tenantId,
      table.branchId,
      table.orderId,
      table.id,
    ),
    unique('production_order_line_number_uk').on(table.tenantId, table.orderId, table.lineNumber),
    uniqueIndex('production_order_line_residue_uidx')
      .on(table.tenantId, table.orderId)
      .where(sql`${table.residueValue} is not null`),
    foreignKey({
      name: 'production_order_line_order_fk',
      columns: [table.tenantId, table.branchId, table.orderId],
      foreignColumns: [productionOrder.tenantId, productionOrder.branchId, productionOrder.id],
    }).onDelete('restrict'),
    check('production_order_line_number_chk', sql`${table.lineNumber} >= 1`),
    check('production_order_line_packed_output_chk', sql`${table.packedOutputNumber} >= 1`),
    check('production_order_line_stage_chk', isStage(sql`${table.stage}`)),
    check(
      'production_order_line_extra_chk',
      sql`${table.isExtra} = (${table.extraReasonCode} is not null)`,
    ),
    check('production_order_line_extra_reason_chk', isCode(sql`${table.extraReasonCode}`)),
    check('production_order_line_exact_chk', sql`${table.exactValue} > 0`),
    check('production_order_line_exact_unit_chk', isUnitCode(sql`${table.exactUnit}`)),
    check('production_order_line_rounded_chk', sql`${table.roundedValue} >= 0`),
    check('production_order_line_base_unit_chk', isUnitCode(sql`${table.baseUnit}`)),
    check(
      'production_order_line_residue_chk',
      sql`(${table.residueValue} is null) = (${table.residueUnit} is null)`,
    ),
    check('production_order_line_residue_unit_chk', isUnitCode(sql`${table.residueUnit}`)),
    check(
      'production_order_line_tolerance_chk',
      sql`${table.underPercent} between 0 and 100 and ${table.overPercent} >= 0`,
    ),
    check(
      'production_order_line_link_chk',
      sql`(${table.linkAttributeKey} is null) = (${table.linkRule} is null)`,
    ),
    check(
      'production_order_line_linked_chk',
      sql`(${table.linkAttributeKey} is not null) = (${table.roundedValue} is null)`,
    ),
    check('production_order_line_link_attribute_key_chk', isCode(sql`${table.linkAttributeKey}`)),
    check('production_order_line_link_rule_chk', inList(sql`${table.linkRule}`, linkRules)),
    check(
      'production_order_line_finished_chk',
      sql`(${table.finishedAt} is null) = (${table.finishedById} is null) and (${table.finishedAt} is null) = (${table.finishedByName} is null)`,
    ),
  ],
);
