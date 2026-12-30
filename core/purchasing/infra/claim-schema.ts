import { sql } from 'drizzle-orm';
import { check, date, foreignKey, index, text, unique, uuid } from 'drizzle-orm/pg-core';
import {
  discrepancyKinds,
  settledWithGoods,
  supplierClaimEntryKinds,
  supplierClaimStatuses,
} from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, unitCodeCheck } from './check-sql';
import { expectedReceiptLineClosure } from './line-progress-schema';
import {
  goodsReceipt,
  goodsReceiptDiscrepancy,
  goodsReceiptLine,
  purchaseOrderLine,
  purchasing,
} from './schema';

/**
 * A claim against a supplier (ADR-0025, amendment of 30 Dec 2026). Its source is a discrepancy of a
 * confirmed goods receipt or a line closure, never both. Only the open quantity, the status and the
 * update stamp change; each change adds a `supplier_claim_entry`.
 */
export const supplierClaim = purchasing.table(
  'supplier_claim',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    /** Owner: master_data.party.id. */
    supplierId: uuid('supplier_id').notNull(),
    purchaseOrderLineId: uuid('purchase_order_line_id').notNull(),
    goodsReceiptId: uuid('goods_receipt_id'),
    goodsReceiptDiscrepancyId: uuid('goods_receipt_discrepancy_id'),
    expectedReceiptLineClosureId: uuid('expected_receipt_line_closure_id'),
    kind: text('kind').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    /** What is neither settled nor withdrawn yet. */
    openValue: quantityColumn('open_value').notNull(),
    unit: text('unit').notNull(),
    reasonCode: text('reason_code').notNull(),
    note: text('note'),
    status: text('status').notNull(),
    /** The branch's business date. */
    claimedOn: date('claimed_on', { mode: 'string' }).notNull(),
  },
  (table) => [
    unique('supplier_claim_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('supplier_claim_discrepancy_uk').on(table.tenantId, table.goodsReceiptDiscrepancyId),
    unique('supplier_claim_closure_uk').on(table.tenantId, table.expectedReceiptLineClosureId),
    index('supplier_claim_order_line_idx').on(table.tenantId, table.purchaseOrderLineId),
    index('supplier_claim_supplier_idx').on(table.tenantId, table.supplierId),
    foreignKey({
      name: 'supplier_claim_order_line_fk',
      columns: [table.tenantId, table.branchId, table.purchaseOrderLineId],
      foreignColumns: [
        purchaseOrderLine.tenantId,
        purchaseOrderLine.branchId,
        purchaseOrderLine.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'supplier_claim_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'supplier_claim_discrepancy_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptDiscrepancyId],
      foreignColumns: [
        goodsReceiptDiscrepancy.tenantId,
        goodsReceiptDiscrepancy.branchId,
        goodsReceiptDiscrepancy.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'supplier_claim_closure_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptLineClosureId],
      foreignColumns: [
        expectedReceiptLineClosure.tenantId,
        expectedReceiptLineClosure.branchId,
        expectedReceiptLineClosure.id,
      ],
    }).onDelete('restrict'),
    check(
      'supplier_claim_source_chk',
      sql`num_nonnulls(${table.goodsReceiptDiscrepancyId}, ${table.expectedReceiptLineClosureId}) = 1 and num_nonnulls(${table.goodsReceiptId}, ${table.goodsReceiptDiscrepancyId}) <> 1`,
    ),
    check('supplier_claim_kind_chk', checkInList(sql`${table.kind}`, discrepancyKinds)),
    check('supplier_claim_quantity_chk', sql`${table.quantityValue} > 0`),
    check('supplier_claim_unit_chk', unitCodeCheck(sql`${table.unit}`)),
    check('supplier_claim_reason_chk', sql`char_length(${table.reasonCode}) between 1 and 40`),
    check('supplier_claim_status_chk', checkInList(sql`${table.status}`, supplierClaimStatuses)),
    check(
      'supplier_claim_open_chk',
      sql`case ${table.status} when 'open' then ${table.openValue} = ${table.quantityValue} when 'partly_settled' then ${table.openValue} > 0 and ${table.openValue} < ${table.quantityValue} else ${table.openValue} = 0 end`,
    ),
  ],
);

/** Append-only (`migration.json`): what was settled or withdrawn of a claim, in the claim's unit. */
export const supplierClaimEntry = purchasing.table(
  'supplier_claim_entry',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    supplierClaimId: uuid('supplier_claim_id').notNull(),
    kind: text('kind').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    /** The goods receipt that brought the replacement. */
    goodsReceiptId: uuid('goods_receipt_id'),
    reason: text('reason'),
    /** Kept as text so the history shows it without a lookup. */
    enteredByName: text('entered_by_name').notNull(),
  },
  (table) => [
    index('supplier_claim_entry_claim_idx').on(table.tenantId, table.supplierClaimId),
    index('supplier_claim_entry_receipt_idx').on(table.tenantId, table.goodsReceiptId),
    foreignKey({
      name: 'supplier_claim_entry_claim_fk',
      columns: [table.tenantId, table.branchId, table.supplierClaimId],
      foreignColumns: [supplierClaim.tenantId, supplierClaim.branchId, supplierClaim.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'supplier_claim_entry_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
    check(
      'supplier_claim_entry_kind_chk',
      checkInList(sql`${table.kind}`, supplierClaimEntryKinds),
    ),
    check('supplier_claim_entry_quantity_chk', sql`${table.quantityValue} > 0`),
    check(
      'supplier_claim_entry_grounds_chk',
      sql`case when ${table.kind} = ${sql.raw(`'${settledWithGoods}'`)} then ${table.goodsReceiptId} is not null and ${table.reason} is null else ${table.goodsReceiptId} is null and char_length(coalesce(${table.reason}, '')) between 1 and 200 end`,
    ),
  ],
);

/**
 * "These goods replace claim …": what a goods receipt line names while it is a draft, in the line's
 * unit. The confirm settles the claims; the entries of the claims are the history.
 */
export const goodsReceiptClaimReplacement = purchasing.table(
  'goods_receipt_claim_replacement',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptLineId: uuid('goods_receipt_line_id').notNull(),
    supplierClaimId: uuid('supplier_claim_id').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
  },
  (table) => [
    unique('goods_receipt_claim_replacement_uk').on(
      table.tenantId,
      table.goodsReceiptLineId,
      table.supplierClaimId,
    ),
    foreignKey({
      name: 'goods_receipt_claim_replacement_line_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptLineId],
      foreignColumns: [goodsReceiptLine.tenantId, goodsReceiptLine.branchId, goodsReceiptLine.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'goods_receipt_claim_replacement_claim_fk',
      columns: [table.tenantId, table.branchId, table.supplierClaimId],
      foreignColumns: [supplierClaim.tenantId, supplierClaim.branchId, supplierClaim.id],
    }).onDelete('restrict'),
    check('goods_receipt_claim_replacement_quantity_chk', sql`${table.quantityValue} > 0`),
  ],
);
