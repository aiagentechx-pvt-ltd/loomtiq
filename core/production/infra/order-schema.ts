import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  inventoryCommandLimits,
  productionOrderEventReasons,
  productionOrderLimits,
  productionOrderOutputRoles,
  productionOrderStatuses,
  recipeLinkRules,
} from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import type { FinalFigures } from '../domain/final-figures';
import { bothOrNeither, inList, isCode, isStage, isUnitCode } from './column-checks';
import { production, recipeVersion } from './schema';

/**
 * A scaled figure before it is rounded, as an exact decimal string. A percentage of a quantity has
 * up to 14 decimals: six of each, and two of the division by 100. A quantity divided by its base
 * batch may never end, and is cut here.
 */
const exactFigureColumn = (name: string) =>
  numeric(name, { precision: 28, scale: productionOrderLimits.exactDecimals, mode: 'string' });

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
    check('production_order_status_chk', inList(sql`${table.status}`, productionOrderStatuses)),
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
    /** The packed output whose own recipe the line comes from. */
    packedOutputNumber: integer('packed_output_number'),
    /** Written by the database. In the key to the output, so that a line names a packed one and no other. */
    packedOutputRole: text('packed_output_role').generatedAlwaysAs(
      (): SQL =>
        sql`case when ${productionOrderLine.packedOutputNumber} is not null then 'packed' end`,
    ),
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
    foreignKey({
      name: 'production_order_line_packed_output_fk',
      columns: [table.tenantId, table.orderId, table.packedOutputNumber, table.packedOutputRole],
      foreignColumns: [
        productionOrderOutput.tenantId,
        productionOrderOutput.orderId,
        productionOrderOutput.outputNumber,
        productionOrderOutput.role,
      ],
    }).onDelete('restrict'),
    check('production_order_line_number_chk', sql`${table.lineNumber} >= 1`),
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
      bothOrNeither(table.residueValue, table.residueUnit),
    ),
    check('production_order_line_residue_unit_chk', isUnitCode(sql`${table.residueUnit}`)),
    check(
      'production_order_line_tolerance_chk',
      sql`${table.underPercent} between 0 and 100 and ${table.overPercent} >= 0`,
    ),
    check('production_order_line_link_chk', bothOrNeither(table.linkAttributeKey, table.linkRule)),
    check(
      'production_order_line_linked_chk',
      sql`(${table.linkAttributeKey} is not null) = (${table.roundedValue} is null)`,
    ),
    check('production_order_line_link_attribute_key_chk', isCode(sql`${table.linkAttributeKey}`)),
    check('production_order_line_link_rule_chk', inList(sql`${table.linkRule}`, recipeLinkRules)),
    check(
      'production_order_line_finished_chk',
      sql`(${table.finishedAt} is null) = (${table.finishedById} is null) and (${table.finishedAt} is null) = (${table.finishedByName} is null)`,
    ),
  ],
);

/**
 * What an order is expected to bring in: the outputs of its recipe version, scaled at release, and
 * the items it is packed in. What it brought in is read from inventory's movements, never stored.
 * On a draft only the packed outputs have rows, and they may change. After the release nothing does;
 * the order repository will refuse it (#1500), not the database.
 */
export const productionOrderOutput = production.table(
  'production_order_output',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    orderId: uuid('order_id').notNull(),
    outputNumber: integer('output_number').notNull(),
    role: text('role').notNull(),
    itemId: uuid('item_id').notNull(),
    variantId: uuid('variant_id'),
    /** On a packed output, the count of pieces, at least one. On any other, zero when a small share rounds to nothing. */
    expectedValue: quantityColumn('expected_value').notNull(),
    expectedUnit: text('expected_unit').notNull(),
    /** The version of the packed item's own recipe, copied at release. Null until then, and on every other output. */
    packedRecipeVersionId: uuid('packed_recipe_version_id'),
    /** Written by the database. In the key to that version, because a packed item's recipe is by quantity (ADR-0039 D6). */
    packedRecipeBasis: text('packed_recipe_basis').generatedAlwaysAs(
      (): SQL =>
        sql`case when ${productionOrderOutput.packedRecipeVersionId} is not null then 'by_quantity' end`,
    ),
  },
  (table) => [
    unique('production_order_output_number_uk').on(
      table.tenantId,
      table.orderId,
      table.outputNumber,
    ),
    /** What a line of a packed output points at. */
    unique('production_order_output_number_role_uk').on(
      table.tenantId,
      table.orderId,
      table.outputNumber,
      table.role,
    ),
    unique('production_order_output_item_uk')
      .on(table.tenantId, table.orderId, table.itemId, table.variantId)
      .nullsNotDistinct(),
    uniqueIndex('production_order_output_main_uidx')
      .on(table.tenantId, table.orderId)
      .where(sql`${table.role} = 'main'`),
    foreignKey({
      name: 'production_order_output_order_fk',
      columns: [table.tenantId, table.branchId, table.orderId],
      foreignColumns: [productionOrder.tenantId, productionOrder.branchId, productionOrder.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'production_order_output_packed_recipe_version_fk',
      columns: [table.tenantId, table.packedRecipeVersionId, table.packedRecipeBasis],
      foreignColumns: [recipeVersion.tenantId, recipeVersion.id, recipeVersion.basis],
    }).onDelete('restrict'),
    check('production_order_output_number_chk', sql`${table.outputNumber} >= 1`),
    check(
      'production_order_output_role_chk',
      inList(sql`${table.role}`, productionOrderOutputRoles),
    ),
    check('production_order_output_expected_chk', sql`${table.expectedValue} >= 0`),
    check('production_order_output_expected_unit_chk', isUnitCode(sql`${table.expectedUnit}`)),
    check(
      'production_order_output_pieces_chk',
      sql`${table.role} <> 'packed' or (${table.expectedValue} >= 1 and ${table.expectedValue} = trunc(${table.expectedValue}))`,
    ),
    check(
      'production_order_output_packed_recipe_chk',
      sql`${table.role} = 'packed' or ${table.packedRecipeVersionId} is null`,
    ),
  ],
);

/**
 * Append-only: one row per change of an order's status, and per reversal of one of its postings,
 * which changes no status. `created_by` and `created_at` say who and when. Listed in
 * `migration.json`, so the app role cannot update or delete it.
 */
export const productionOrderStatusEvent = production.table(
  'production_order_status_event',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    orderId: uuid('order_id').notNull(),
    /** Null on the first event. */
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    reason: text('reason').notNull(),
    /** What the person chose as the reason of a cancel or a reversal. */
    reasonCode: text('reason_code'),
    /** The stock movement that started the order, or the one that was reversed. */
    movementId: uuid('movement_id'),
    /** Yield and loss, stored once when the order is closed. Nothing is posted after that. */
    finalFigures: jsonb('final_figures').$type<FinalFigures>(),
    /** Kept as text, so a read shows the person without a lookup. */
    createdByName: text('created_by_name').notNull(),
  },
  (table) => [
    index('production_order_status_event_order_idx').on(table.tenantId, table.orderId),
    // No move goes back, so an order enters a status once. A reversal enters none.
    uniqueIndex('production_order_status_event_to_uidx')
      .on(table.tenantId, table.orderId, table.toStatus)
      .where(sql`${table.reason} <> 'posting_reversed'`),
    foreignKey({
      name: 'production_order_status_event_order_fk',
      columns: [table.tenantId, table.branchId, table.orderId],
      foreignColumns: [productionOrder.tenantId, productionOrder.branchId, productionOrder.id],
    }).onDelete('restrict'),
    check(
      'production_order_status_event_from_chk',
      inList(sql`${table.fromStatus}`, productionOrderStatuses),
    ),
    check(
      'production_order_status_event_to_chk',
      inList(sql`${table.toStatus}`, productionOrderStatuses),
    ),
    check(
      'production_order_status_event_reason_chk',
      inList(sql`${table.reason}`, productionOrderEventReasons),
    ),
    // Each reason leads to one status. A reversal changes none, and every reason that is not named
    // here has the name of its status.
    check(
      'production_order_status_event_reason_status_chk',
      sql`${table.toStatus} = case when ${table.reason} = 'saved' then 'draft' when ${table.reason} in ('first_issue', 'first_dispensing', 'first_output') then 'in_progress' when ${table.reason} = 'posting_reversed' then ${table.fromStatus} else ${table.reason} end`,
    ),
    check(
      'production_order_status_event_first_chk',
      sql`(${table.fromStatus} is null) = (${table.reason} = 'saved')`,
    ),
    check(
      'production_order_status_event_reason_code_given_chk',
      sql`(${table.reasonCode} is not null) = (${table.reason} in ('cancelled', 'posting_reversed'))`,
    ),
    check('production_order_status_event_reason_code_chk', isCode(sql`${table.reasonCode}`)),
    check(
      'production_order_status_event_movement_chk',
      sql`(${table.movementId} is not null) = (${table.reason} in ('first_issue', 'first_dispensing', 'first_output', 'posting_reversed'))`,
    ),
    check(
      'production_order_status_event_figures_chk',
      sql`(${table.finalFigures} is not null) = (${table.reason} = 'closed') and jsonb_typeof(${table.finalFigures}) = 'object'`,
    ),
  ],
);
