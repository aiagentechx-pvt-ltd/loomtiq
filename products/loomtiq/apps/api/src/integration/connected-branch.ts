import { boolean, integer, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';

const rowColumns = {
  id: uuid('id').notNull(),
  tenantId: uuid('tenant_id').notNull(),
  branchId: uuid('branch_id').notNull(),
  createdBy: uuid('created_by').notNull(),
  updatedBy: uuid('updated_by').notNull(),
};
const integrationTables = pgSchema('integration');
const connectionProbe = integrationTables.table('connection', {
  ...rowColumns,
  name: text('name').notNull(),
  adapterKey: text('adapter_key').notNull(),
  settings: jsonb('settings').notNull(),
  sandbox: boolean('sandbox').notNull(),
  state: text('state').notNull(),
  sendsInParallelMax: integer('sends_in_parallel_max').notNull(),
  retryWaitsMinutes: integer('retry_waits_minutes').array().notNull(),
  adapterTimeoutSeconds: integer('adapter_timeout_seconds').notNull(),
  unitMappingsVersion: integer('unit_mappings_version').notNull(),
});
const unitMappingProbe = integrationTables.table('unit_mapping', {
  ...rowColumns,
  connectionId: uuid('connection_id').notNull(),
  setVersion: integer('set_version').notNull(),
  unitCode: text('unit_code').notNull(),
  externalUnitCode: text('external_unit_code').notNull(),
  decimals: integer('decimals').notNull(),
  savedAt: timestamp('saved_at', { withTimezone: true, mode: 'date' }).notNull(),
  savedById: uuid('saved_by_id').notNull(),
  savedByName: text('saved_by_name').notNull(),
});

const FIRST_SET_VERSION = 1;

/**
 * Connects a branch to an external system that keeps the given decimals, by unit code. The rows are
 * written straight in the tables: the host has no route to connect a branch until #501.
 */
export async function connectBranch(
  host: { readonly db: AppDatabase; readonly resolver: ScopeResolver },
  connected: {
    readonly tenantId: string;
    readonly userId: string;
    readonly branchId: string;
    readonly mappedDecimals: Readonly<Record<string, number>>;
  },
): Promise<void> {
  const { tenantId, userId, branchId, mappedDecimals } = connected;
  const rowOf = () => ({
    id: uuidv7(),
    tenantId,
    branchId,
    createdBy: userId,
    updatedBy: userId,
  });
  const auth = { tenantId, userId, assignment: { level: 'corporate' as const } };
  await withScopedTransaction(host.db, auth, host.resolver, async (tx) => {
    const connection = {
      ...rowOf(),
      name: 'External system',
      adapterKey: 'adapter_a',
      settings: {},
      sandbox: true,
      state: 'active',
      sendsInParallelMax: 1,
      retryWaitsMinutes: [5],
      adapterTimeoutSeconds: 60,
      unitMappingsVersion: FIRST_SET_VERSION,
    };
    await tx.insert(connectionProbe).values(connection);
    await tx.insert(unitMappingProbe).values(
      Object.entries(mappedDecimals).map(([unitCode, decimals]) => ({
        ...rowOf(),
        connectionId: connection.id,
        setVersion: FIRST_SET_VERSION,
        unitCode,
        externalUnitCode: unitCode,
        decimals,
        savedAt: new Date(),
        savedById: userId,
        savedByName: 'Demo owner',
      })),
    );
  });
}
