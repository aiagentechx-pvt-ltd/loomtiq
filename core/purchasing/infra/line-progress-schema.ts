import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, text, unique, uuid } from 'drizzle-orm/pg-core';
import { closeRestDecisions } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, unitCodeCheck } from './check-sql';
import { expectedReceipt, expectedReceiptLine, purchasing } from './schema';

/** Append-only (`migration.json`): what a person closed on one line of an expected receipt, because it will not come. */
export const expectedReceiptLineClosure = purchasing.table(
  'expected_receipt_line_closure',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    expectedReceiptId: uuid('expected_receipt_id').notNull(),
    expectedReceiptLineId: uuid('expected_receipt_line_id').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    unit: text('unit').notNull(),
    decision: text('decision').notNull(),
    reasonCode: text('reason_code').notNull(),
    note: text('note'),
    /** True when the tolerance asked for a second person: that person is the row's creator. */
    neededApproval: boolean('needed_approval').notNull(),
    /** The branch's business date. */
    closedOn: date('closed_on', { mode: 'string' }).notNull(),
  },
  (table) => [
    unique('expected_receipt_line_closure_tenant_branch_id_uk').on(
      table.tenantId,
      table.branchId,
      table.id,
    ),
    index('expected_receipt_line_closure_receipt_idx').on(table.tenantId, table.expectedReceiptId),
    foreignKey({
      name: 'expected_receipt_line_closure_receipt_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptId],
      foreignColumns: [expectedReceipt.tenantId, expectedReceipt.branchId, expectedReceipt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'expected_receipt_line_closure_line_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptLineId],
      foreignColumns: [
        expectedReceiptLine.tenantId,
        expectedReceiptLine.branchId,
        expectedReceiptLine.id,
      ],
    }).onDelete('restrict'),
    check('expected_receipt_line_closure_quantity_chk', sql`${table.quantityValue} > 0`),
    check('expected_receipt_line_closure_unit_chk', unitCodeCheck(sql`${table.unit}`)),
    check(
      'expected_receipt_line_closure_decision_chk',
      checkInList(sql`${table.decision}`, closeRestDecisions),
    ),
    check(
      'expected_receipt_line_closure_reason_chk',
      sql`char_length(${table.reasonCode}) between 1 and 40`,
    ),
  ],
);

/**
 * A projection, rewritten when a part is confirmed or reversed or a rest is closed: the history is in
 * the goods receipts and the closings. Lines have no row until a part is
 * confirmed, and never when it was confirmed before this table existed: then nothing more is expected.
 */
export const expectedReceiptLineProgress = purchasing.table(
  'expected_receipt_line_progress',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    expectedReceiptId: uuid('expected_receipt_id').notNull(),
    expectedReceiptLineId: uuid('expected_receipt_line_id').notNull(),
    declaredValue: quantityColumn('declared_value').notNull(),
    receivedValue: quantityColumn('received_value').notNull(),
    closedValue: quantityColumn('closed_value').notNull(),
    stillExpectedValue: quantityColumn('still_expected_value').notNull(),
    unit: text('unit').notNull(),
    /** The branch's business date since which the line has a rest. Null when nothing is still expected. */
    keptOpenSince: date('kept_open_since', { mode: 'string' }),
  },
  (table) => [
    unique('expected_receipt_line_progress_line_uk').on(
      table.tenantId,
      table.expectedReceiptLineId,
    ),
    index('expected_receipt_line_progress_receipt_idx').on(table.tenantId, table.expectedReceiptId),
    foreignKey({
      name: 'expected_receipt_line_progress_receipt_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptId],
      foreignColumns: [expectedReceipt.tenantId, expectedReceipt.branchId, expectedReceipt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'expected_receipt_line_progress_line_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptLineId],
      foreignColumns: [
        expectedReceiptLine.tenantId,
        expectedReceiptLine.branchId,
        expectedReceiptLine.id,
      ],
    }).onDelete('restrict'),
    check('expected_receipt_line_progress_declared_chk', sql`${table.declaredValue} >= 0`),
    check('expected_receipt_line_progress_received_chk', sql`${table.receivedValue} >= 0`),
    check('expected_receipt_line_progress_closed_chk', sql`${table.closedValue} >= 0`),
    check(
      'expected_receipt_line_progress_still_expected_chk',
      sql`${table.stillExpectedValue} between 0 and ${table.declaredValue}`,
    ),
    check('expected_receipt_line_progress_unit_chk', unitCodeCheck(sql`${table.unit}`)),
  ],
);
