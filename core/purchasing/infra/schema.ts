import { sql, type SQL } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  integer,
  numeric,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  discrepancyDispositions,
  discrepancyKinds,
  expectedReceiptStatuses,
  goodsReceiptStatuses,
  inventoryReadLimits,
  purchaseOrderLineStatuses,
  purchaseOrderStatuses,
  submitterKinds,
  unloadingActions,
  waitingLimits,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { moneyColumns } from '@loomtiq/money/columns';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';

/**
 * Postgres schema purchasing: purchase orders, expected receipts and goods receipts.
 * Ids of other modules (supplier, item, location, movement) are checked ids, not foreign keys.
 */
export const purchasing = moduleSchema('purchasing');

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
function checkInList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/** A unit code is 1 to 10 letters or digits, as the contract says. */
function unitCodeCheck(column: SQL): SQL {
  const pattern = `^[A-Za-z0-9]{1,${inventoryReadLimits.unitCodeLength}}$`;
  return sql`${column} ~ ${sql.raw(`'${pattern}'`)}`;
}

export const purchaseOrder = purchasing.table(
  'purchase_order',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    /** Null while the order is a draft. */
    number: text('number'),
    revision: integer('revision').notNull().default(1),
    /** Owner: master_data.party.id. */
    supplierId: uuid('supplier_id').notNull(),
    orderDate: date('order_date', { mode: 'string' }).notNull(),
    status: text('status').notNull(),
    currency: text('currency'),
    note: text('note'),
    sourceSystemKey: text('source_system_key').notNull().default('loomtiq'),
    sourceExternalId: text('source_external_id'),
  },
  (table) => [
    unique('purchase_order_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex('purchase_order_tenant_number_uidx')
      .on(table.tenantId, table.number)
      .where(sql`${table.number} is not null`),
    uniqueIndex('purchase_order_tenant_source_uidx')
      .on(table.tenantId, table.sourceSystemKey, table.sourceExternalId)
      .where(sql`${table.sourceExternalId} is not null`),
    check('purchase_order_status_chk', checkInList(sql`${table.status}`, purchaseOrderStatuses)),
    check('purchase_order_revision_chk', sql`${table.revision} >= 1`),
  ],
);

export const purchaseOrderLine = purchasing.table(
  'purchase_order_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    /** Owner: master_data.item.id. */
    itemId: uuid('item_id').notNull(),
    /** Always null in the demo slice. */
    variantId: uuid('variant_id'),
    orderedValue: quantityColumn('ordered_value').notNull(),
    orderedUnit: text('ordered_unit').notNull(),
    expectedDate: date('expected_date', { mode: 'string' }),
    unitPriceAmount: numeric('unit_price_amount', { precision: 20, scale: 6, mode: 'string' }),
    unitPriceCurrency: text('unit_price_currency'),
    note: text('note'),
    status: text('status').notNull(),
  },
  (table) => [
    unique('purchase_order_line_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('purchase_order_line_number_uk').on(
      table.tenantId,
      table.purchaseOrderId,
      table.lineNumber,
    ),
    foreignKey({
      name: 'purchase_order_line_order_fk',
      columns: [table.tenantId, table.branchId, table.purchaseOrderId],
      foreignColumns: [purchaseOrder.tenantId, purchaseOrder.branchId, purchaseOrder.id],
    }).onDelete('restrict'),
    check('purchase_order_line_number_chk', sql`${table.lineNumber} >= 1`),
    check('purchase_order_line_ordered_chk', sql`${table.orderedValue} > 0`),
    check('purchase_order_line_unit_chk', unitCodeCheck(sql`${table.orderedUnit}`)),
    check(
      'purchase_order_line_status_chk',
      checkInList(sql`${table.status}`, purchaseOrderLineStatuses),
    ),
  ],
);

export const expectedReceipt = purchasing.table(
  'expected_receipt',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    /** Null while the receipt is a draft. */
    number: text('number'),
    status: text('status').notNull(),
    submittedBy: text('submitted_by').notNull(),
    /** Owner: master_data.party.id. */
    supplierId: uuid('supplier_id').notNull(),
    expectedArrivalDate: date('expected_arrival_date', { mode: 'string' }).notNull(),
    supplierDocumentRef: text('supplier_document_ref'),
    vehicleRef: text('vehicle_ref'),
    /** The expected receipt this one replaces. */
    replaces: uuid('replaces'),
  },
  (table) => [
    unique('expected_receipt_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    check(
      'expected_receipt_status_chk',
      checkInList(sql`${table.status}`, expectedReceiptStatuses),
    ),
    check(
      'expected_receipt_submitted_by_chk',
      checkInList(sql`${table.submittedBy}`, submitterKinds),
    ),
  ],
);

export const expectedReceiptLine = purchasing.table(
  'expected_receipt_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    expectedReceiptId: uuid('expected_receipt_id').notNull(),
    purchaseOrderLineId: uuid('purchase_order_line_id').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
    supplierLotCode: text('supplier_lot_code'),
  },
  (table) => [
    unique('expected_receipt_line_po_line_uk').on(
      table.tenantId,
      table.expectedReceiptId,
      table.purchaseOrderLineId,
    ),
    foreignKey({
      name: 'expected_receipt_line_receipt_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptId],
      foreignColumns: [expectedReceipt.tenantId, expectedReceipt.branchId, expectedReceipt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'expected_receipt_line_po_line_fk',
      columns: [table.tenantId, table.branchId, table.purchaseOrderLineId],
      foreignColumns: [
        purchaseOrderLine.tenantId,
        purchaseOrderLine.branchId,
        purchaseOrderLine.id,
      ],
    }).onDelete('restrict'),
    check('expected_receipt_line_quantity_chk', sql`${table.quantityValue} > 0`),
    check('expected_receipt_line_unit_chk', unitCodeCheck(sql`${table.quantityUnit}`)),
  ],
);

export const goodsReceipt = purchasing.table(
  'goods_receipt',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    /** Null while the receipt is a draft. */
    number: text('number'),
    status: text('status').notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    /** Owner: master_data.party.id. */
    supplierId: uuid('supplier_id').notNull(),
    expectedReceiptId: uuid('expected_receipt_id'),
    deliveryNoteRef: text('delivery_note_ref'),
    vehicleRef: text('vehicle_ref'),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }),
    /** Names kept as text so the screen shows them without a lookup. */
    createdByName: text('created_by_name').notNull(),
    lastSavedByName: text('last_saved_by_name').notNull(),
    lastSavedBy: uuid('last_saved_by').notNull(),
    /** Owner: inventory.movement.id; set when the receipt is posted. */
    movementId: uuid('movement_id'),
  },
  (table) => [
    unique('goods_receipt_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex('goods_receipt_tenant_number_uidx')
      .on(table.tenantId, table.number)
      .where(sql`${table.number} is not null`),
    foreignKey({
      name: 'goods_receipt_expected_receipt_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptId],
      foreignColumns: [expectedReceipt.tenantId, expectedReceipt.branchId, expectedReceipt.id],
    }).onDelete('restrict'),
    check('goods_receipt_status_chk', checkInList(sql`${table.status}`, goodsReceiptStatuses)),
  ],
);

export const goodsReceiptLine = purchasing.table(
  'goods_receipt_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptId: uuid('goods_receipt_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    purchaseOrderLineId: uuid('purchase_order_line_id').notNull(),
    expectedValue: quantityColumn('expected_value').notNull(),
    /** The order line's open quantity when last saved, so the tolerance check reads the same later. */
    openValue: quantityColumn('open_value').notNull(),
    countedValue: quantityColumn('counted_value').notNull(),
    acceptedValue: quantityColumn('accepted_value').notNull(),
    unit: text('unit').notNull(),
    /** Owner: inventory.location.id. */
    toLocationId: uuid('to_location_id').notNull(),
    lotCode: text('lot_code'),
  },
  (table) => [
    unique('goods_receipt_line_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('goods_receipt_line_number_uk').on(
      table.tenantId,
      table.goodsReceiptId,
      table.lineNumber,
    ),
    foreignKey({
      name: 'goods_receipt_line_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'goods_receipt_line_po_line_fk',
      columns: [table.tenantId, table.branchId, table.purchaseOrderLineId],
      foreignColumns: [
        purchaseOrderLine.tenantId,
        purchaseOrderLine.branchId,
        purchaseOrderLine.id,
      ],
    }).onDelete('restrict'),
    check('goods_receipt_line_number_chk', sql`${table.lineNumber} >= 1`),
    check(
      'goods_receipt_line_quantities_chk',
      sql`${table.expectedValue} >= 0 and ${table.openValue} >= 0 and ${table.countedValue} >= 0 and ${table.acceptedValue} >= 0`,
    ),
    check('goods_receipt_line_unit_chk', unitCodeCheck(sql`${table.unit}`)),
  ],
);

export const goodsReceiptDiscrepancy = purchasing.table(
  'goods_receipt_discrepancy',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptLineId: uuid('goods_receipt_line_id').notNull(),
    kind: text('kind').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    reasonCode: text('reason_code').notNull(),
    disposition: text('disposition').notNull(),
    note: text('note'),
  },
  (table) => [
    unique('goods_receipt_discrepancy_tenant_branch_id_uk').on(
      table.tenantId,
      table.branchId,
      table.id,
    ),
    foreignKey({
      name: 'goods_receipt_discrepancy_line_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptLineId],
      foreignColumns: [goodsReceiptLine.tenantId, goodsReceiptLine.branchId, goodsReceiptLine.id],
    }).onDelete('restrict'),
    check('goods_receipt_discrepancy_kind_chk', checkInList(sql`${table.kind}`, discrepancyKinds)),
    check('goods_receipt_discrepancy_quantity_chk', sql`${table.quantityValue} > 0`),
    check(
      'goods_receipt_discrepancy_reason_chk',
      sql`char_length(${table.reasonCode}) between 1 and 40`,
    ),
    check(
      'goods_receipt_discrepancy_disposition_chk',
      checkInList(sql`${table.disposition}`, discrepancyDispositions),
    ),
  ],
);

/** One photo on one discrepancy. The file itself is attached to the receipt through `platform/files`. */
export const goodsReceiptDiscrepancyPhoto = purchasing.table(
  'goods_receipt_discrepancy_photo',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptDiscrepancyId: uuid('goods_receipt_discrepancy_id').notNull(),
    /** Owner: files.attachment.id. */
    attachmentId: uuid('attachment_id').notNull(),
  },
  (table) => [
    unique('goods_receipt_discrepancy_photo_uk').on(
      table.tenantId,
      table.goodsReceiptDiscrepancyId,
      table.attachmentId,
    ),
    foreignKey({
      name: 'goods_receipt_discrepancy_photo_discrepancy_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptDiscrepancyId],
      foreignColumns: [
        goodsReceiptDiscrepancy.tenantId,
        goodsReceiptDiscrepancy.branchId,
        goodsReceiptDiscrepancy.id,
      ],
    }).onDelete('restrict'),
  ],
);

/** Append-only: one row per timer action on a draft receipt. Listed in `migration.json` so the app role cannot update or delete it. */
export const goodsReceiptUnloadingEvent = purchasing.table(
  'goods_receipt_unloading_event',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptId: uuid('goods_receipt_id').notNull(),
    action: text('action', { enum: unloadingActions }).notNull(),
    at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull(),
    /** Set for a pause only. */
    reason: text('reason'),
    /** Names kept as text so the screen shows them without a lookup. */
    byId: uuid('by_id').notNull(),
    byName: text('by_name').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'goods_receipt_unloading_event_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
    check(
      'goods_receipt_unloading_event_action_chk',
      checkInList(sql`${table.action}`, unloadingActions),
    ),
    check(
      'goods_receipt_unloading_event_reason_chk',
      sql`(${table.reason} is not null) = (${table.action} = 'pause')`,
    ),
  ],
);

const waitingRate = moneyColumns('rate');

/** How long one supplier's vehicle may wait for free at one branch, and what each extra hour costs. */
export const supplierWaitingTerms = purchasing.table(
  'supplier_waiting_terms',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    /** Owner: master_data.party.id. */
    supplierId: uuid('supplier_id').notNull(),
    freeMinutes: integer('free_minutes').notNull(),
    ...waitingRate.columns,
  },
  (table) => [
    unique('supplier_waiting_terms_supplier_uk').on(
      table.tenantId,
      table.branchId,
      table.supplierId,
    ),
    check(
      'supplier_waiting_terms_free_minutes_chk',
      sql`${table.freeMinutes} between 0 and ${sql.raw(String(waitingLimits.freeMinutesMax))}`,
    ),
    check('supplier_waiting_terms_rate_chk', sql`${table.rateAmount} >= 0`),
    waitingRate.currencyCheck(table.rateCurrency, 'supplier_waiting_terms'),
  ],
);

const chargeRate = moneyColumns('rate');
const chargeAmount = moneyColumns('amount');
const instant = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Append-only (`migration.json`): the waiting charge of one gate visit, with the terms it used. */
export const goodsReceiptWaitingCharge = purchasing.table(
  'goods_receipt_waiting_charge',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptId: uuid('goods_receipt_id').notNull(),
    /** Owner: gate.gate_visit.id. */
    gateVisitId: uuid('gate_visit_id').notNull(),
    gateInAt: instant('gate_in_at').notNull(),
    unloadingStartedAt: instant('unloading_started_at').notNull(),
    waitingSeconds: integer('waiting_seconds').notNull(),
    freeMinutes: integer('free_minutes').notNull(),
    chargeableMinutes: integer('chargeable_minutes').notNull(),
    ...chargeRate.columns,
    ...chargeAmount.columns,
  },
  (table) => [
    unique('goods_receipt_waiting_charge_visit_uk').on(table.tenantId, table.gateVisitId),
    foreignKey({
      name: 'goods_receipt_waiting_charge_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
    check(
      'goods_receipt_waiting_charge_not_negative_chk',
      sql`${table.waitingSeconds} >= 0 and ${table.freeMinutes} >= 0 and ${table.chargeableMinutes} >= 0 and ${table.rateAmount} >= 0 and ${table.amountAmount} >= 0`,
    ),
    check(
      'goods_receipt_waiting_charge_currency_chk',
      sql`${table.rateCurrency} = ${table.amountCurrency}`,
    ),
    chargeRate.currencyCheck(table.rateCurrency, 'goods_receipt_waiting_charge'),
  ],
);
