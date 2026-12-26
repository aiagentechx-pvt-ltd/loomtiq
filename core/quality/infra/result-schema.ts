import { sql } from 'drizzle-orm';
import { check, foreignKey, integer, text, unique, uuid } from 'drizzle-orm/pg-core';
import {
  dispositionActions,
  inspectionVerdicts,
  inspectMoreAction,
  receiptResultVerdicts,
} from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, disposition, inspection, inspectionUnit, quality } from './schema';

/** Append-only: the result of one finished unit, written once. */
export const unitResult = quality.table(
  'unit_result',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    unitId: uuid('unit_id').notNull(),
    verdict: text('verdict').notNull(),
    grade: text('grade'),
    finishedByName: text('finished_by_name').notNull(),
  },
  (table) => [
    unique('unit_result_tenant_unit_uk').on(table.tenantId, table.unitId),
    unique('unit_result_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    foreignKey({
      name: 'unit_result_unit_fk',
      columns: [table.tenantId, table.branchId, table.unitId],
      foreignColumns: [inspectionUnit.tenantId, inspectionUnit.branchId, inspectionUnit.id],
    }).onDelete('restrict'),
    check('unit_result_verdict_chk', checkInList(sql`${table.verdict}`, inspectionVerdicts)),
  ],
);

/** Append-only: the result of one finished inspection, written once. `unitsInspected` counts the units it covers. */
export const lotResult = quality.table(
  'lot_result',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    inspectionId: uuid('inspection_id').notNull(),
    verdict: text('verdict').notNull(),
    grade: text('grade'),
    unitsInspected: integer('units_inspected').notNull(),
    finishedByName: text('finished_by_name').notNull(),
  },
  (table) => [
    unique('lot_result_tenant_inspection_uk').on(table.tenantId, table.inspectionId),
    unique('lot_result_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    foreignKey({
      name: 'lot_result_inspection_fk',
      columns: [table.tenantId, table.branchId, table.inspectionId],
      foreignColumns: [inspection.tenantId, inspection.branchId, inspection.id],
    }).onDelete('restrict'),
    check('lot_result_verdict_chk', checkInList(sql`${table.verdict}`, inspectionVerdicts)),
    check('lot_result_units_inspected_chk', sql`${table.unitsInspected} >= 1`),
  ],
);

/**
 * Append-only: one named figure of a unit result or a lot result, with the decimals to show it and
 * the limit it was judged against. Exactly one of the two owners is set, and a code appears once
 * per owner.
 */
export const resultMeasure = quality.table(
  'result_measure',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    unitResultId: uuid('unit_result_id'),
    lotResultId: uuid('lot_result_id'),
    code: text('code').notNull(),
    value: quantityColumn('value').notNull(),
    unit: text('unit'),
    decimals: integer('decimals').notNull(),
    limitValue: quantityColumn('limit_value'),
  },
  (table) => [
    unique('result_measure_unit_result_code_uk').on(table.tenantId, table.unitResultId, table.code),
    unique('result_measure_lot_result_code_uk').on(table.tenantId, table.lotResultId, table.code),
    foreignKey({
      name: 'result_measure_unit_result_fk',
      columns: [table.tenantId, table.branchId, table.unitResultId],
      foreignColumns: [unitResult.tenantId, unitResult.branchId, unitResult.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'result_measure_lot_result_fk',
      columns: [table.tenantId, table.branchId, table.lotResultId],
      foreignColumns: [lotResult.tenantId, lotResult.branchId, lotResult.id],
    }).onDelete('restrict'),
    check(
      'result_measure_one_owner_chk',
      sql`(${table.unitResultId} is null) <> (${table.lotResultId} is null)`,
    ),
    // The column keeps six decimals, so a measure is never shown with more.
    check('result_measure_decimals_chk', sql`${table.decimals} between 0 and 6`),
  ],
);

/**
 * Append-only: what a decision does with one stock key, with the key's own quantity. Every
 * decision on a request that has a stock key stores one line per key, whole-lot or mixed
 * (`partial_release`).
 */
export const dispositionLine = quality.table(
  'disposition_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    dispositionId: uuid('disposition_id').notNull(),
    stockKeyId: text('stock_key_id').notNull(),
    handlingUnitCode: text('handling_unit_code').notNull(),
    action: text('action').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
  },
  (table) => [
    unique('disposition_line_disposition_stock_key_uk').on(
      table.tenantId,
      table.dispositionId,
      table.stockKeyId,
    ),
    foreignKey({
      name: 'disposition_line_disposition_fk',
      columns: [table.tenantId, table.branchId, table.dispositionId],
      foreignColumns: [disposition.tenantId, disposition.branchId, disposition.id],
    }).onDelete('restrict'),
    check(
      'disposition_line_action_chk',
      checkInList(sql`${table.action}`, [...dispositionActions, inspectMoreAction]),
    ),
    check('disposition_line_quantity_chk', sql`${table.quantityValue} > 0`),
  ],
);

/**
 * Append-only: one result for a whole receipt of a branch (source module, type and id, without the line).
 * A second record of the same receipt is refused; changing a result is a later task.
 */
export const receiptResult = quality.table(
  'receipt_result',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    sourceModule: text('source_module').notNull(),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id').notNull(),
    verdict: text('verdict').$type<(typeof receiptResultVerdicts)[number]>().notNull(),
    reasonCode: text('reason_code'),
    note: text('note'),
    recordedByName: text('recorded_by_name').notNull(),
  },
  (table) => [
    unique('receipt_result_tenant_branch_source_uk').on(
      table.tenantId,
      table.branchId,
      table.sourceModule,
      table.sourceType,
      table.sourceId,
    ),
    unique('receipt_result_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    check('receipt_result_verdict_chk', checkInList(sql`${table.verdict}`, receiptResultVerdicts)),
    check(
      'receipt_result_fail_reason_chk',
      sql`(${table.verdict} <> 'fail') or (${table.reasonCode} is not null)`,
    ),
  ],
);
