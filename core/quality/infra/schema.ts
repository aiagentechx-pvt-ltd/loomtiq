import { sql, type SQL } from 'drizzle-orm';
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
import {
  dispositionStates,
  inspectionKinds,
  inspectionPriorities,
  inspectionRequestStates,
  inspectionSources,
  inspectionStates,
  inspectMoreAction,
  sampleOrigins,
  storedDispositionActions,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';

export const quality = moduleSchema('quality');

/** The source of a request for what a production order made. Its document is an order, never a receipt. */
export const PRODUCTION_OUTPUT_SOURCE: (typeof inspectionSources)[number] = 'production_output';

/** The source of a request for a lot that came from a supplier. */
export const GOODS_RECEIPT_SOURCE: (typeof inspectionSources)[number] = 'goods_receipt';

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
export function checkInList(column: SQL, values: readonly string[]): SQL {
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
    /** The person the request is given to. Null: nobody. */
    assigneeId: uuid('assignee_id'),
    note: text('note'),
  },
  (table) => [
    unique('inspection_request_tenant_id_uk').on(table.tenantId, table.id),
    unique('inspection_request_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('inspection_request_tenant_number_uk').on(table.tenantId, table.number),
    uniqueIndex('inspection_request_source_line_uidx')
      .on(table.tenantId, table.sourceModule, table.sourceType, table.sourceId, table.sourceLineId)
      .where(sql`${table.sourceLineId} is not null and ${table.previousRequestId} is null`),
    // Serves the read of a receipt's releases: it states a source line and no previous request.
    index('inspection_request_source_idx')
      .on(table.tenantId, table.sourceModule, table.sourceType, table.sourceId)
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
    /** The branch's business date of the decision; null on decisions made before it was kept, or when the host gave none. */
    decidedOn: date('decided_on', { mode: 'string' }),
    /** How many more units `inspect_more` asked for; null for any other action. */
    furtherUnits: integer('further_units'),
  },
  (table) => [
    index('disposition_decided_on_idx')
      .on(table.tenantId, table.branchId, table.decidedOn)
      .where(sql`${table.decidedOn} is not null`),
    unique('disposition_tenant_id_uk').on(table.tenantId, table.id),
    unique('disposition_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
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
    check(
      'disposition_action_chk',
      checkInList(sql`${table.action}`, [...storedDispositionActions, inspectMoreAction]),
    ),
    check(
      'disposition_further_units_chk',
      sql`(${table.action} = ${sql.raw(`'${inspectMoreAction}'`)}) = (${table.furtherUnits} is not null)`,
    ),
    check('disposition_further_units_count_chk', sql`${table.furtherUnits} >= 1`),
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
    /** The lot of the unit's stock; null for an item not tracked by lot, and on rows stored before it was kept. */
    lotCode: text('lot_code'),
  },
  (table) => [
    unique('inspection_request_stock_key_uk').on(table.tenantId, table.requestId, table.stockKeyId),
    index('inspection_request_stock_key_request_idx').on(table.tenantId, table.requestId),
    index('inspection_request_stock_key_handling_unit_idx').on(
      table.tenantId,
      table.branchId,
      table.handlingUnitCode,
    ),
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

/**
 * One inspection of a request. `params_snapshot` is the canonical text of the parameters it was
 * judged by (ADR-0026 D4), stored byte for byte. The state changes once, from open to finished.
 */
export const inspection = quality.table(
  'inspection',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    requestId: uuid('request_id').notNull(),
    standardCode: text('standard_code').notNull(),
    standardVersion: integer('standard_version').notNull(),
    packVersion: text('pack_version').notNull(),
    methodKey: text('method_key').notNull(),
    methodVersion: integer('method_version').notNull(),
    minimumUnits: integer('minimum_units').notNull(),
    paramsSnapshot: text('params_snapshot').notNull(),
    /** Canonical text of the sampling plan it was started with; null in a first round with no plan. */
    samplingSnapshot: text('sampling_snapshot'),
    state: text('state').notNull(),
    startedByName: text('started_by_name').notNull(),
  },
  (table) => [
    unique('inspection_tenant_request_uk').on(table.tenantId, table.requestId),
    unique('inspection_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('inspection_tenant_branch_id_request_uk').on(
      table.tenantId,
      table.branchId,
      table.id,
      table.requestId,
    ),
    foreignKey({
      name: 'inspection_request_fk',
      columns: [table.tenantId, table.branchId, table.requestId],
      foreignColumns: [
        inspectionRequest.tenantId,
        inspectionRequest.branchId,
        inspectionRequest.id,
      ],
    }).onDelete('restrict'),
    check('inspection_state_chk', checkInList(sql`${table.state}`, inspectionStates)),
    check('inspection_minimum_units_chk', sql`${table.minimumUnits} >= 1`),
  ],
);

/**
 * One stock key under inspection, with its own quantity. The start command checks that the key
 * belongs to the request (a request made with one stock key has no key rows to point at). The
 * state changes once, from open to finished.
 */
export const inspectionUnit = quality.table(
  'inspection_unit',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    inspectionId: uuid('inspection_id').notNull(),
    requestId: uuid('request_id').notNull(),
    stockKeyId: text('stock_key_id').notNull(),
    label: text('label').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
    position: integer('position').notNull(),
    state: text('state').notNull(),
    /** Written once, when the unit is finished; null unless the plan counts pieces. */
    piecesChecked: integer('pieces_checked'),
  },
  (table) => [
    unique('inspection_unit_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('inspection_unit_tenant_branch_inspection_id_uk').on(
      table.tenantId,
      table.branchId,
      table.inspectionId,
      table.id,
    ),
    unique('inspection_unit_inspection_stock_key_uk').on(
      table.tenantId,
      table.inspectionId,
      table.stockKeyId,
    ),
    index('inspection_unit_inspection_idx').on(table.tenantId, table.inspectionId),
    foreignKey({
      name: 'inspection_unit_inspection_fk',
      columns: [table.tenantId, table.branchId, table.inspectionId, table.requestId],
      foreignColumns: [
        inspection.tenantId,
        inspection.branchId,
        inspection.id,
        inspection.requestId,
      ],
    }).onDelete('restrict'),
    check('inspection_unit_state_chk', checkInList(sql`${table.state}`, inspectionStates)),
    check('inspection_unit_quantity_chk', sql`${table.quantityValue} > 0`),
    check('inspection_unit_pieces_checked_chk', sql`${table.piecesChecked} >= 1`),
  ],
);

/** What happened to a unit of the sample. A unit is in the sample when it joined and was not taken out. */
export const sampleEntries = ['joined', 'taken_out'] as const;

/**
 * Append-only: a unit that joined the sample of its inspection, with why, or one that was taken
 * out, with the pack's reason. Taking a unit out is a new row, never a delete (ADR-0026 D3).
 */
export const inspectionSampleUnit = quality.table(
  'inspection_sample_unit',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    inspectionId: uuid('inspection_id').notNull(),
    inspectionUnitId: uuid('inspection_unit_id').notNull(),
    entry: text('entry').$type<(typeof sampleEntries)[number]>().notNull(),
    /** Why the unit joined; null when it was taken out. */
    origin: text('origin').$type<(typeof sampleOrigins)[number]>(),
    /** The lot of the unit's stock; null when the request does not state it. */
    lotCode: text('lot_code'),
    /** Why the unit was taken out, and by whom; both null when it joined. */
    reasonCode: text('reason_code'),
    removedByName: text('removed_by_name'),
  },
  (table) => [
    unique('inspection_sample_unit_entry_uk').on(
      table.tenantId,
      table.inspectionUnitId,
      table.entry,
    ),
    index('inspection_sample_unit_inspection_idx').on(table.tenantId, table.inspectionId),
    foreignKey({
      name: 'inspection_sample_unit_unit_fk',
      columns: [table.tenantId, table.branchId, table.inspectionId, table.inspectionUnitId],
      foreignColumns: [
        inspectionUnit.tenantId,
        inspectionUnit.branchId,
        inspectionUnit.inspectionId,
        inspectionUnit.id,
      ],
    }).onDelete('restrict'),
    check('inspection_sample_unit_entry_chk', checkInList(sql`${table.entry}`, sampleEntries)),
    check('inspection_sample_unit_origin_chk', checkInList(sql`${table.origin}`, sampleOrigins)),
    check(
      'inspection_sample_unit_joined_chk',
      sql`(${table.entry} = 'joined') = (${table.origin} is not null)`,
    ),
    check(
      'inspection_sample_unit_taken_out_chk',
      sql`(${table.entry} = 'taken_out') = (${table.reasonCode} is not null) and (${table.entry} = 'taken_out') = (${table.removedByName} is not null)`,
    ),
  ],
);

/** Append-only: one measurement of a unit. A correction is a `result_void` row, never an update. */
export const characteristicResult = quality.table(
  'characteristic_result',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    unitId: uuid('unit_id').notNull(),
    characteristicCode: text('characteristic_code').notNull(),
    value: quantityColumn('value').notNull(),
    unit: text('unit').notNull(),
    recordedByName: text('recorded_by_name').notNull(),
  },
  (table) => [
    unique('characteristic_result_tenant_branch_id_uk').on(
      table.tenantId,
      table.branchId,
      table.id,
    ),
    index('characteristic_result_unit_idx').on(table.tenantId, table.unitId),
    foreignKey({
      name: 'characteristic_result_unit_fk',
      columns: [table.tenantId, table.branchId, table.unitId],
      foreignColumns: [inspectionUnit.tenantId, inspectionUnit.branchId, inspectionUnit.id],
    }).onDelete('restrict'),
  ],
);

/**
 * Append-only: one defect found on a unit. `along` is a position along the unit as a length, so
 * its value and unit are both set or both null.
 */
export const defectRecord = quality.table(
  'defect_record',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    unitId: uuid('unit_id').notNull(),
    defectCode: text('defect_code').notNull(),
    severityClass: text('severity_class').notNull(),
    alongValue: quantityColumn('along_value'),
    alongUnit: text('along_unit'),
    zone: text('zone'),
    recordedByName: text('recorded_by_name').notNull(),
  },
  (table) => [
    unique('defect_record_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    index('defect_record_unit_idx').on(table.tenantId, table.unitId),
    foreignKey({
      name: 'defect_record_unit_fk',
      columns: [table.tenantId, table.branchId, table.unitId],
      foreignColumns: [inspectionUnit.tenantId, inspectionUnit.branchId, inspectionUnit.id],
    }).onDelete('restrict'),
    check(
      'defect_record_along_chk',
      sql`(${table.alongValue} is null) = (${table.alongUnit} is null)`,
    ),
  ],
);

/**
 * Append-only: the voiding of one result line, with the reason. Exactly one of the two line
 * references is set, and a line is voided at most once.
 */
export const resultVoid = quality.table(
  'result_void',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    characteristicResultId: uuid('characteristic_result_id'),
    defectRecordId: uuid('defect_record_id'),
    reason: text('reason').notNull(),
    voidedByName: text('voided_by_name').notNull(),
  },
  (table) => [
    unique('result_void_characteristic_result_uk').on(table.tenantId, table.characteristicResultId),
    unique('result_void_defect_record_uk').on(table.tenantId, table.defectRecordId),
    foreignKey({
      name: 'result_void_characteristic_result_fk',
      columns: [table.tenantId, table.branchId, table.characteristicResultId],
      foreignColumns: [
        characteristicResult.tenantId,
        characteristicResult.branchId,
        characteristicResult.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'result_void_defect_record_fk',
      columns: [table.tenantId, table.branchId, table.defectRecordId],
      foreignColumns: [defectRecord.tenantId, defectRecord.branchId, defectRecord.id],
    }).onDelete('restrict'),
    check(
      'result_void_one_line_chk',
      sql`(${table.characteristicResultId} is null) <> (${table.defectRecordId} is null)`,
    ),
  ],
);
