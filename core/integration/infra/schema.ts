import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  jsonb,
  type PgColumn,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  connectionStates,
  flowStates,
  integrationLimits,
  inventoryCommandLimits,
  inventoryReadLimits,
  outboundRecordKinds,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { between, checkInList, codeOfLength, textOfLength } from './check-sql';

/**
 * Postgres schema integration: sending stock documents to a branch's external system.
 */
export const integration = moduleSchema('integration');

/** One branch's link to one external system. */
export const connection = integration.table(
  'connection',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    name: text('name').notNull(),
    adapterKey: text('adapter_key').notNull(),
    /** The adapter's own form values. Never a secret. */
    settings: jsonb('settings').$type<Record<string, string>>().notNull(),
    /** While on, documents go to the adapter's sandbox and never to the real target. */
    sandbox: boolean('sandbox').notNull(),
    state: text('state', { enum: connectionStates }).notNull(),
    sendsInParallelMax: integer('sends_in_parallel_max').notNull(),
    retryWaitsMinutes: integer('retry_waits_minutes').array().notNull(),
    adapterTimeoutSeconds: integer('adapter_timeout_seconds').notNull(),
    /** The unit mapping set version in force. 0 when none was saved. */
    unitMappingsVersion: integer('unit_mappings_version').notNull().default(0),
  },
  (table) => [
    unique('connection_tenant_branch_uk').on(table.tenantId, table.branchId),
    unique('connection_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('connection_tenant_name_uk').on(table.tenantId, table.name),
    check('connection_name_chk', textOfLength(table.name, integrationLimits.nameLength)),
    check(
      'connection_adapter_key_chk',
      codeOfLength(table.adapterKey, '[a-z0-9_]', inventoryCommandLimits.codeLength),
    ),
    check('connection_state_chk', checkInList(table.state, connectionStates)),
    check(
      'connection_sends_in_parallel_max_chk',
      between(table.sendsInParallelMax, 1, integrationLimits.sendsInParallelMax),
    ),
    // `cardinality`, because `array_length` of an empty list is null and a null check passes.
    check(
      'connection_retry_waits_count_chk',
      between(sql`cardinality(${table.retryWaitsMinutes})`, 1, integrationLimits.retryWaitsMax),
    ),
    check(
      'connection_retry_waits_minutes_chk',
      sql`array_position(${table.retryWaitsMinutes}, null) is null and 1 <= all (${table.retryWaitsMinutes}) and ${sql.raw(String(integrationLimits.retryWaitMinutesMax))} >= all (${table.retryWaitsMinutes})`,
    ),
    check(
      'connection_adapter_timeout_seconds_chk',
      between(
        table.adapterTimeoutSeconds,
        integrationLimits.adapterTimeoutSecondsMin,
        integrationLimits.adapterTimeoutSecondsMax,
      ),
    ),
    check('connection_unit_mappings_version_chk', sql`${table.unitMappingsVersion} >= 0`),
  ],
);

/** The row belongs to a connection of its own tenant and branch. */
export function connectionForeignKey(
  name: string,
  table: { tenantId: PgColumn; branchId: PgColumn; connectionId: PgColumn },
) {
  return foreignKey({
    name,
    columns: [table.tenantId, table.branchId, table.connectionId],
    foreignColumns: [connection.tenantId, connection.branchId, connection.id],
  }).onDelete('restrict');
}

/** One kind of document sent on a connection, switched on or off on its own. */
export const flow = integration.table(
  'flow',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    connectionId: uuid('connection_id').notNull(),
    flowKey: text('flow_key', { enum: outboundRecordKinds }).notNull(),
    state: text('state', { enum: flowStates }).notNull(),
    /** Only events posted at or after this instant are sent. Null while the flow has never been on. */
    switchedOnAt: timestamp('switched_on_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    unique('flow_connection_key_uk').on(table.tenantId, table.connectionId, table.flowKey),
    connectionForeignKey('flow_connection_fk', table),
    check('flow_key_chk', checkInList(table.flowKey, outboundRecordKinds)),
    check('flow_state_chk', checkInList(table.state, flowStates)),
    check('flow_switched_on_chk', sql`${table.state} = 'off' or ${table.switchedOnAt} is not null`),
  ],
);

/** Append-only: the external system's code and decimals for one unit, in one saved version of the set. */
export const unitMapping = integration.table(
  'unit_mapping',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    connectionId: uuid('connection_id').notNull(),
    setVersion: integer('set_version').notNull(),
    unitCode: text('unit_code').notNull(),
    externalUnitCode: text('external_unit_code').notNull(),
    decimals: integer('decimals').notNull(),
    savedAt: timestamp('saved_at', { withTimezone: true, mode: 'date' }).notNull(),
    savedById: uuid('saved_by_id').notNull(),
    /** Kept as text so the screen shows it without a lookup. */
    savedByName: text('saved_by_name').notNull(),
  },
  (table) => [
    unique('unit_mapping_version_unit_uk').on(
      table.tenantId,
      table.connectionId,
      table.setVersion,
      table.unitCode,
    ),
    connectionForeignKey('unit_mapping_connection_fk', table),
    check('unit_mapping_set_version_chk', sql`${table.setVersion} >= 1`),
    check(
      'unit_mapping_unit_code_chk',
      codeOfLength(table.unitCode, '[A-Za-z0-9]', inventoryReadLimits.unitCodeLength),
    ),
    check(
      'unit_mapping_external_unit_code_chk',
      textOfLength(table.externalUnitCode, integrationLimits.externalUnitCodeLength),
    ),
    check(
      'unit_mapping_decimals_chk',
      between(table.decimals, 0, integrationLimits.externalDecimalsMax),
    ),
  ],
);

/** How far intake has read the events of a connection's branch. */
export const intakeCursor = integration.table(
  'intake_cursor',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    connectionId: uuid('connection_id').notNull(),
    readUpTo: timestamp('read_up_to', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [
    unique('intake_cursor_connection_uk').on(table.tenantId, table.connectionId),
    connectionForeignKey('intake_cursor_connection_fk', table),
  ],
);
