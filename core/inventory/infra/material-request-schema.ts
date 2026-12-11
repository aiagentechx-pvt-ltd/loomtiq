import { sql } from 'drizzle-orm';
import {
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
import { materialRequestStates } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, inventory, itemCopy, itemVariantCopy, location, stockKey } from './schema';

/**
 * A branch request for stock to a production place. Numbers are unique per tenant
 * (same rule as purchasing). Rows are never deleted while lines remain.
 */
export const materialRequest = inventory.table(
  'material_request',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    number: text('number').notNull(),
    state: text('state').notNull(),
    forDocumentType: text('for_document_type'),
    /** Outside reference; not a foreign key (same as movement.source_document_id). */
    forDocumentId: uuid('for_document_id'),
    forDocumentCode: text('for_document_code'),
    neededBy: date('needed_by', { mode: 'string' }).notNull(),
    raisedOn: date('raised_on', { mode: 'string' }).notNull(),
    toLocationId: uuid('to_location_id').notNull(),
    note: text('note'),
    cancelReasonCode: text('cancel_reason_code'),
    raisedByName: text('raised_by_name').notNull(),
  },
  (table) => [
    unique('material_request_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex('material_request_tenant_number_uidx').on(table.tenantId, table.number),
    index('material_request_tenant_branch_state_needed_by_idx').on(
      table.tenantId,
      table.branchId,
      table.state,
      table.neededBy,
    ),
    foreignKey({
      name: 'material_request_to_location_fk',
      columns: [table.tenantId, table.branchId, table.toLocationId],
      foreignColumns: [location.tenantId, location.branchId, location.id],
    }).onDelete('restrict'),
    check('material_request_state_chk', checkInList(sql`${table.state}`, materialRequestStates)),
    check(
      'material_request_for_document_chk',
      sql`(${table.forDocumentType} is null) = (${table.forDocumentCode} is null)`,
    ),
    check(
      'material_request_cancel_reason_chk',
      sql`(${table.state} = 'cancelled' and ${table.cancelReasonCode} is not null) or (${table.state} <> 'cancelled' and ${table.cancelReasonCode} is null)`,
    ),
    check(
      'material_request_note_chk',
      sql`${table.note} is null or char_length(${table.note}) <= 500`,
    ),
  ],
);

/**
 * One requested quantity on a material request. Unique `(tenant_id, branch_id, id)`
 * so MRI-T04 can point a reservation at a line in the same branch.
 */
export const materialRequestLine = inventory.table(
  'material_request_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    materialRequestId: uuid('material_request_id').notNull(),
    lineNo: integer('line_no').notNull(),
    itemId: uuid('item_id').notNull(),
    variantId: uuid('variant_id'),
    requestedQuantityValue: quantityColumn('requested_quantity_value').notNull(),
    requestedQuantityUnit: text('requested_quantity_unit').notNull(),
    requestedBase: quantityColumn('requested_base').notNull(),
  },
  (table) => [
    unique('material_request_line_tenant_branch_id_uk').on(
      table.tenantId,
      table.branchId,
      table.id,
    ),
    unique('material_request_line_number_uk').on(
      table.tenantId,
      table.branchId,
      table.materialRequestId,
      table.lineNo,
    ),
    foreignKey({
      name: 'material_request_line_request_fk',
      columns: [table.tenantId, table.branchId, table.materialRequestId],
      foreignColumns: [materialRequest.tenantId, materialRequest.branchId, materialRequest.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'material_request_line_item_fk',
      columns: [table.tenantId, table.itemId],
      foreignColumns: [itemCopy.tenantId, itemCopy.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'material_request_line_variant_fk',
      columns: [table.tenantId, table.itemId, table.variantId],
      foreignColumns: [itemVariantCopy.tenantId, itemVariantCopy.itemId, itemVariantCopy.id],
    }).onDelete('restrict'),
    check('material_request_line_number_chk', sql`${table.lineNo} >= 1`),
    check('material_request_line_quantity_value_chk', sql`${table.requestedQuantityValue} > 0`),
    check('material_request_line_requested_base_chk', sql`${table.requestedBase} > 0`),
  ],
);

/**
 * A hard hold of base quantity at one stock key for one request line. The state
 * (`reservationStates`) is derived from the three quantities, never stored.
 * The line is a foreign key because inside a module every reference is one (ADR-0016);
 * design 6.12's generic demand reference (module, document, line) arrives with the
 * first demand module outside inventory.
 */
export const reservation = inventory.table(
  'reservation',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    materialRequestLineId: uuid('material_request_line_id').notNull(),
    stockKeyId: uuid('stock_key_id').notNull(),
    reservedBase: quantityColumn('reserved_base').notNull(),
    consumedBase: quantityColumn('consumed_base').notNull().default('0'),
    releasedBase: quantityColumn('released_base').notNull().default('0'),
    policyId: text('policy_id').notNull(),
    policyVersion: integer('policy_version').notNull(),
    reservedByName: text('reserved_by_name').notNull(),
  },
  (table) => [
    index('reservation_tenant_branch_stock_key_idx').on(
      table.tenantId,
      table.branchId,
      table.stockKeyId,
    ),
    index('reservation_tenant_request_line_idx').on(table.tenantId, table.materialRequestLineId),
    foreignKey({
      name: 'reservation_request_line_fk',
      columns: [table.tenantId, table.branchId, table.materialRequestLineId],
      foreignColumns: [
        materialRequestLine.tenantId,
        materialRequestLine.branchId,
        materialRequestLine.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'reservation_stock_key_fk',
      columns: [table.tenantId, table.stockKeyId, table.branchId],
      foreignColumns: [stockKey.tenantId, stockKey.id, stockKey.branchId],
    }).onDelete('restrict'),
    check('reservation_reserved_base_chk', sql`${table.reservedBase} > 0`),
    check('reservation_consumed_base_chk', sql`${table.consumedBase} >= 0`),
    check('reservation_released_base_chk', sql`${table.releasedBase} >= 0`),
    check(
      'reservation_total_chk',
      sql`${table.consumedBase} + ${table.releasedBase} <= ${table.reservedBase}`,
    ),
    check('reservation_policy_version_chk', sql`${table.policyVersion} >= 1`),
  ],
);
