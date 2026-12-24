import { sql, type SQL } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type PgColumn,
} from 'drizzle-orm/pg-core';
import {
  inventoryCommandLimits,
  inventoryReadLimits,
  itemMasterLimits,
  stockCheckResults,
  stockCheckTriggers,
} from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, codeOfLength, textOfLength } from './check-sql';
import { connectionForeignKey, integration } from './schema';

export const FILE_NAME_LENGTH_MAX = 200;
/** One line per item and location in a file, whatever the case of the codes. */
export const SNAPSHOT_ITEM_LOCATION_INDEX = 'stock_snapshot_line_item_location_uidx';
/** The same for the lines of a check. */
export const CHECK_ITEM_LOCATION_INDEX = 'stock_check_line_item_location_uidx';

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

const isUnitCode = (unit: PgColumn): SQL =>
  codeOfLength(unit, '[A-Za-z0-9]', inventoryReadLimits.unitCodeLength);

/** The codes are no longer than master data allows. */
const itemAndLocationChecks = (
  prefix: string,
  table: { itemCode: PgColumn; locationCode: PgColumn },
) => [
  check(`${prefix}_item_code_chk`, textOfLength(table.itemCode, itemMasterLimits.codeLength)),
  check(
    `${prefix}_location_code_chk`,
    textOfLength(table.locationCode, inventoryCommandLimits.codeLength),
  ),
];

/** Append-only: the external system's stock by item and location, as a person uploaded it. */
export const stockSnapshot = integration.table(
  'stock_snapshot',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    connectionId: uuid('connection_id').notNull(),
    /** When the external system's stock was read. The person states it. */
    takenAt: instant('taken_at').notNull(),
    fileName: text('file_name').notNull(),
    rowCount: integer('row_count').notNull(),
    importedAt: instant('imported_at').notNull(),
    importedById: uuid('imported_by_id').notNull(),
    /** Kept as text so the screen shows it without a lookup. */
    importedByName: text('imported_by_name').notNull(),
  },
  (table) => [
    unique('stock_snapshot_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    index('stock_snapshot_latest_idx').on(
      table.tenantId,
      table.connectionId,
      table.importedAt.desc().nullsFirst(),
      table.id.desc().nullsFirst(),
    ),
    connectionForeignKey('stock_snapshot_connection_fk', table),
    check('stock_snapshot_file_name_chk', textOfLength(table.fileName, FILE_NAME_LENGTH_MAX)),
    check('stock_snapshot_row_count_chk', sql`${table.rowCount} >= 0`),
  ],
);

/** Append-only: one row of a stock file. */
export const stockSnapshotLine = integration.table(
  'stock_snapshot_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    snapshotId: uuid('snapshot_id').notNull(),
    /** As a person sees it in the file: the first row under the headings is 2. */
    rowNumber: integer('row_number').notNull(),
    /** The codes as the file writes them. The unit is spelled as in the unit list. */
    itemCode: text('item_code').notNull(),
    locationCode: text('location_code').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
  },
  (table) => [
    uniqueIndex(SNAPSHOT_ITEM_LOCATION_INDEX).on(
      table.tenantId,
      table.snapshotId,
      sql`lower(${table.itemCode})`,
      sql`lower(${table.locationCode})`,
    ),
    foreignKey({
      name: 'stock_snapshot_line_snapshot_fk',
      columns: [table.tenantId, table.branchId, table.snapshotId],
      foreignColumns: [stockSnapshot.tenantId, stockSnapshot.branchId, stockSnapshot.id],
    }).onDelete('restrict'),
    ...itemAndLocationChecks('stock_snapshot_line', table),
    check('stock_snapshot_line_row_number_chk', sql`${table.rowNumber} >= 1`),
    check('stock_snapshot_line_quantity_chk', sql`${table.quantityValue} >= 0`),
    check('stock_snapshot_line_unit_chk', isUnitCode(table.quantityUnit)),
  ],
);

/** Append-only: one comparison of a stock file with loomtiq's balances, and its counts. */
export const stockCheck = integration.table(
  'stock_check',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    connectionId: uuid('connection_id').notNull(),
    snapshotId: uuid('snapshot_id').notNull(),
    checkedAt: instant('checked_at').notNull(),
    trigger: text('trigger', { enum: stockCheckTriggers }).notNull(),
    compared: integer('compared').notNull(),
    matched: integer('matched').notNull(),
    mismatched: integer('mismatched').notNull(),
    inFlight: integer('in_flight').notNull(),
    unitDiffers: integer('unit_differs').notNull(),
    onlyHere: integer('only_here').notNull(),
    onlyThere: integer('only_there').notNull(),
  },
  (table) => {
    const counts = [
      table.matched,
      table.mismatched,
      table.inFlight,
      table.unitDiffers,
      table.onlyHere,
      table.onlyThere,
    ];
    return [
      unique('stock_check_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
      index('stock_check_latest_idx').on(
        table.tenantId,
        table.connectionId,
        table.checkedAt.desc().nullsFirst(),
        table.id.desc().nullsFirst(),
      ),
      connectionForeignKey('stock_check_connection_fk', table),
      foreignKey({
        name: 'stock_check_snapshot_fk',
        columns: [table.tenantId, table.branchId, table.snapshotId],
        foreignColumns: [stockSnapshot.tenantId, stockSnapshot.branchId, stockSnapshot.id],
      }).onDelete('restrict'),
      check('stock_check_trigger_chk', checkInList(table.trigger, stockCheckTriggers)),
      check('stock_check_counts_chk', sql`least(${sql.join(counts, sql`, `)}) >= 0`),
      check('stock_check_compared_chk', sql`${table.compared} = ${sql.join(counts, sql` + `)}`),
    ];
  },
);

/** One side holds a quantity with its unit, or nothing. */
const pairComplete = (value: PgColumn, unit: PgColumn): SQL =>
  sql`(${value} is null) = (${unit} is null)`;

/** Append-only: one item and location that did not match. Quantities here can be below zero, as stock can. */
export const stockCheckLine = integration.table(
  'stock_check_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    checkId: uuid('check_id').notNull(),
    itemCode: text('item_code').notNull(),
    locationCode: text('location_code').notNull(),
    hereValue: quantityColumn('here_value'),
    hereUnit: text('here_unit'),
    thereValue: quantityColumn('there_value'),
    thereUnit: text('there_unit'),
    /** Here less there, when both sides are in one unit. */
    differenceValue: quantityColumn('difference_value'),
    result: text('result', { enum: stockCheckResults }).notNull(),
  },
  (table) => [
    uniqueIndex(CHECK_ITEM_LOCATION_INDEX).on(
      table.tenantId,
      table.checkId,
      sql`lower(${table.itemCode})`,
      sql`lower(${table.locationCode})`,
    ),
    foreignKey({
      name: 'stock_check_line_check_fk',
      columns: [table.tenantId, table.branchId, table.checkId],
      foreignColumns: [stockCheck.tenantId, stockCheck.branchId, stockCheck.id],
    }).onDelete('restrict'),
    ...itemAndLocationChecks('stock_check_line', table),
    check('stock_check_line_result_chk', checkInList(table.result, stockCheckResults)),
    check('stock_check_line_here_pair_chk', pairComplete(table.hereValue, table.hereUnit)),
    check('stock_check_line_there_pair_chk', pairComplete(table.thereValue, table.thereUnit)),
    check('stock_check_line_here_unit_chk', isUnitCode(table.hereUnit)),
    check('stock_check_line_there_unit_chk', isUnitCode(table.thereUnit)),
    check('stock_check_line_there_chk', sql`${table.thereValue} >= 0`),
    // Stock that moved after the file was read may have no row in the file, so `in_flight` needs one side only.
    check(
      'stock_check_line_sides_chk',
      sql`case ${table.result}
        when 'only_here' then ${table.hereValue} is not null and ${table.thereValue} is null
        when 'only_there' then ${table.hereValue} is null and ${table.thereValue} is not null
        when 'in_flight' then ${table.hereValue} is not null or ${table.thereValue} is not null
        else ${table.hereValue} is not null and ${table.thereValue} is not null
          and (${table.differenceValue} is null) = (${table.result} = 'unit_differs') end`,
    ),
    // `is not distinct from`, because a line with one side has a null unit, and a null check passes.
    check(
      'stock_check_line_difference_chk',
      sql`(${table.differenceValue} is not null) = (${table.hereUnit} is not distinct from ${table.thereUnit})`,
    ),
    // A null difference passes: the check above says when there is one. Never 0: equal sides are counted, not listed.
    check(
      'stock_check_line_difference_value_chk',
      sql`${table.differenceValue} = ${table.hereValue} - ${table.thereValue} and ${table.differenceValue} <> 0`,
    ),
  ],
);
