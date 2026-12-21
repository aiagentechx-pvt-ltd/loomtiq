import { sql, type SQL } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  dispositionActions,
  dispositionStates,
  inspectionKinds,
  inspectionPriorities,
  inspectionRequestStates,
  inspectionSources,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';

export const quality = moduleSchema('quality');

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
function checkInList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/**
 * A request to inspect one lot, owned by one branch. `item_id`, `supplier_id` and
 * `previous_request_id` are checked ids (the command checks them; no foreign key to
 * another module). `stock_key_id` is inventory's stock key as text, null when inventory is off.
 */
export const inspectionRequest = quality.table(
  'inspection_request',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    number: text('number').notNull(),
    kind: text('kind').notNull(),
    source: text('source').notNull(),
    sourceModule: text('source_module'),
    sourceType: text('source_type'),
    sourceId: text('source_id'),
    sourceLineId: text('source_line_id'),
    itemId: uuid('item_id').notNull(),
    variantId: uuid('variant_id'),
    supplierId: uuid('supplier_id'),
    stockKeyId: text('stock_key_id'),
    lotCode: text('lot_code').notNull(),
    lotValue: quantityColumn('lot_value').notNull(),
    lotUnit: text('lot_unit').notNull(),
    dueDate: date('due_date', { mode: 'string' }),
    priority: text('priority').notNull(),
    state: text('state').notNull(),
    previousRequestId: uuid('previous_request_id'),
    note: text('note'),
  },
  (table) => [
    unique('inspection_request_tenant_id_uk').on(table.tenantId, table.id),
    unique('inspection_request_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('inspection_request_tenant_number_uk').on(table.tenantId, table.number),
    uniqueIndex('inspection_request_source_line_uidx')
      .on(table.tenantId, table.sourceModule, table.sourceType, table.sourceId, table.sourceLineId)
      .where(sql`${table.sourceLineId} is not null`),
    index('inspection_request_tenant_branch_state_idx').on(
      table.tenantId,
      table.branchId,
      table.state,
    ),
    check('inspection_request_kind_chk', checkInList(sql`${table.kind}`, inspectionKinds)),
    check('inspection_request_source_chk', checkInList(sql`${table.source}`, inspectionSources)),
    check(
      'inspection_request_priority_chk',
      checkInList(sql`${table.priority}`, inspectionPriorities),
    ),
    check(
      'inspection_request_state_chk',
      checkInList(sql`${table.state}`, inspectionRequestStates),
    ),
    check('inspection_request_lot_value_chk', sql`${table.lotValue} > 0`),
  ],
);

/** The decision on one request, written once. `movement_id` is inventory's movement, a checked id. */
export const disposition = quality.table(
  'disposition',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    requestId: uuid('request_id').notNull(),
    action: text('action').notNull(),
    state: text('state').notNull(),
    reason: text('reason'),
    movementId: uuid('movement_id'),
    decidedByName: text('decided_by_name').notNull(),
  },
  (table) => [
    unique('disposition_tenant_id_uk').on(table.tenantId, table.id),
    unique('disposition_tenant_request_uk').on(table.tenantId, table.requestId),
    foreignKey({
      name: 'disposition_request_fk',
      columns: [table.tenantId, table.branchId, table.requestId],
      foreignColumns: [
        inspectionRequest.tenantId,
        inspectionRequest.branchId,
        inspectionRequest.id,
      ],
    }).onDelete('restrict'),
    check('disposition_action_chk', checkInList(sql`${table.action}`, dispositionActions)),
    check('disposition_state_chk', checkInList(sql`${table.state}`, dispositionStates)),
  ],
);

/**
 * Append-only: one stock key of a request made from handling units, with the unit's code and its
 * own quantity. Listed in `migration.json` so the app role cannot update or delete it.
 */
export const inspectionRequestStockKey = quality.table(
  'inspection_request_stock_key',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    requestId: uuid('request_id').notNull(),
    stockKeyId: text('stock_key_id').notNull(),
    handlingUnitCode: text('handling_unit_code').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
  },
  (table) => [
    unique('inspection_request_stock_key_uk').on(table.tenantId, table.requestId, table.stockKeyId),
    index('inspection_request_stock_key_request_idx').on(table.tenantId, table.requestId),
    foreignKey({
      name: 'inspection_request_stock_key_request_fk',
      columns: [table.tenantId, table.branchId, table.requestId],
      foreignColumns: [
        inspectionRequest.tenantId,
        inspectionRequest.branchId,
        inspectionRequest.id,
      ],
    }).onDelete('restrict'),
    check('inspection_request_stock_key_quantity_chk', sql`${table.quantityValue} > 0`),
  ],
);
