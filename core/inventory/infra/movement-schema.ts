import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { coreMovementTypes } from '../domain/movement-type';
import { inventory } from './inventory-pg';
import { checkInList, conversionFactorColumn } from './schema-checks';
import { stockKey } from './schema';

const conversionTiers = ['same', 'standard', 'item'] as const;
const movementTypeKeys = coreMovementTypes.map((type) => type.key);

/**
 * One posted stock change. Append-only: the application role inserts, never
 * updates or deletes. At most one reversal points at a given movement.
 */
export const movement = inventory.table(
  'movement',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    movementType: text('movement_type').notNull(),
    commandId: uuid('command_id').notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }).notNull(),
    sourceDocumentType: text('source_document_type'),
    sourceDocumentId: uuid('source_document_id'),
    sourceDocumentCode: text('source_document_code'),
    reasonCode: text('reason_code'),
    note: text('note'),
    /** Owner: quality.disposition.id. Checked by the posting path. */
    dispositionId: uuid('disposition_id'),
    postedByName: text('posted_by_name').notNull(),
    reversalOf: uuid('reversal_of'),
  },
  (table) => [
    unique('movement_tenant_id_uk').on(table.tenantId, table.id),
    unique('movement_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('movement_tenant_command_id_uk').on(table.tenantId, table.commandId),
    index('movement_tenant_branch_posted_at_idx').on(
      table.tenantId,
      table.branchId,
      table.postedAt,
    ),
    // The movement list's order, read backwards. The branch comes last so PostgreSQL skips other
    // branches' rows without reading the table; a branch with only old movements needs that.
    index('movement_tenant_posted_at_idx').on(
      table.tenantId,
      table.postedAt,
      table.id,
      table.branchId,
    ),
    // A lot's trace follows the document. The code is last: a document with no id is found by it.
    index('movement_source_document_idx').on(
      table.tenantId,
      table.sourceDocumentType,
      table.sourceDocumentId,
      table.sourceDocumentCode,
    ),
    uniqueIndex('movement_reversal_once_uidx')
      .on(table.tenantId, table.branchId, table.reversalOf)
      .where(sql`${table.reversalOf} is not null`),
    foreignKey({
      name: 'movement_reversal_of_fk',
      columns: [table.tenantId, table.branchId, table.reversalOf],
      foreignColumns: [table.tenantId, table.branchId, table.id],
    }).onDelete('restrict'),
    check('movement_type_chk', checkInList(sql`${table.movementType}`, movementTypeKeys)),
  ],
);

/**
 * One positive quantity moving from a from key to a to key. Append-only with
 * its movement. A virtual location may hold a stock key but never a balance.
 */
export const movementLine = inventory.table(
  'movement_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    movementId: uuid('movement_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    fromStockKeyId: uuid('from_stock_key_id').notNull(),
    toStockKeyId: uuid('to_stock_key_id').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
    baseQuantity: quantityColumn('base_quantity').notNull(),
    conversionTier: text('conversion_tier').notNull(),
    conversionFactor: conversionFactorColumn('conversion_factor').notNull(),
  },
  (table) => [
    unique('movement_line_tenant_id_uk').on(table.tenantId, table.id),
    unique('movement_line_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('movement_line_number_uk').on(
      table.tenantId,
      table.branchId,
      table.movementId,
      table.lineNumber,
    ),
    index('movement_line_to_stock_key_idx').on(table.tenantId, table.toStockKeyId),
    index('movement_line_from_stock_key_idx').on(table.tenantId, table.fromStockKeyId),
    foreignKey({
      name: 'movement_line_movement_fk',
      columns: [table.tenantId, table.branchId, table.movementId],
      foreignColumns: [movement.tenantId, movement.branchId, movement.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'movement_line_from_stock_key_fk',
      columns: [table.tenantId, table.fromStockKeyId, table.branchId],
      foreignColumns: [stockKey.tenantId, stockKey.id, stockKey.branchId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'movement_line_to_stock_key_fk',
      columns: [table.tenantId, table.toStockKeyId, table.branchId],
      foreignColumns: [stockKey.tenantId, stockKey.id, stockKey.branchId],
    }).onDelete('restrict'),
    check('movement_line_number_chk', sql`${table.lineNumber} >= 1`),
    check('movement_line_keys_differ_chk', sql`${table.fromStockKeyId} <> ${table.toStockKeyId}`),
    check('movement_line_quantity_value_chk', sql`${table.quantityValue} > 0`),
    check('movement_line_base_quantity_chk', sql`${table.baseQuantity} > 0`),
    check(
      'movement_line_conversion_tier_chk',
      checkInList(sql`${table.conversionTier}`, conversionTiers),
    ),
    check('movement_line_conversion_factor_chk', sql`${table.conversionFactor} > 0`),
  ],
);
