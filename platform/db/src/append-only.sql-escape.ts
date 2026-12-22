import { escapeIdentifier, type PoolClient } from 'pg';
import { MigrationError } from './errors';
import { assertPostgresIdentifier } from './identifiers';
import { APP_ROLE } from './roles';

/**
 * After `grantAppDml` re-applies full DML, take UPDATE, DELETE, and TRUNCATE
 * back off append-only tables. Missing tables are skipped. The caller checks
 * for a missing name only after the module's last grant.
 */
export async function revokeAppendOnlyPrivileges(
  client: PoolClient,
  schema: string,
  tables: readonly string[],
): Promise<void> {
  if (tables.length === 0) {
    return;
  }
  assertPostgresIdentifier(schema, 'schema');
  const app = escapeIdentifier(APP_ROLE);
  const schemaIdent = escapeIdentifier(schema);
  for (const table of tables) {
    assertPostgresIdentifier(table, 'table');
    if (!(await tableExists(client, schema, table))) {
      continue;
    }
    const qualified = `${schemaIdent}.${escapeIdentifier(table)}`;
    await client.query(`revoke update, delete, truncate on table ${qualified} from ${app}`);
  }
}

/**
 * After `grantAppDml` re-applies full DML, take UPDATE and TRUNCATE back off
 * prunable tables. The app role keeps SELECT, INSERT, and DELETE. Missing
 * tables are skipped; the caller checks for a missing name after the module's
 * last grant.
 */
export async function revokeUpdatePrivileges(
  client: PoolClient,
  schema: string,
  tables: readonly string[],
): Promise<void> {
  if (tables.length === 0) {
    return;
  }
  assertPostgresIdentifier(schema, 'schema');
  const app = escapeIdentifier(APP_ROLE);
  const schemaIdent = escapeIdentifier(schema);
  for (const table of tables) {
    assertPostgresIdentifier(table, 'table');
    if (!(await tableExists(client, schema, table))) {
      continue;
    }
    const qualified = `${schemaIdent}.${escapeIdentifier(table)}`;
    await client.query(`revoke update, truncate on table ${qualified} from ${app}`);
  }
}

/**
 * Fail when a name in `appendOnlyTables` or `prunableTables` was never
 * created. `migrationJson` is the module file that listed it.
 */
export async function assertAppendOnlyTablesExist(
  client: PoolClient,
  schema: string,
  tables: readonly string[],
  migrationJson: string,
  listName: 'appendOnlyTables' | 'prunableTables' = 'appendOnlyTables',
): Promise<void> {
  if (tables.length === 0) {
    return;
  }
  assertPostgresIdentifier(schema, 'schema');
  const missing: string[] = [];
  for (const table of tables) {
    assertPostgresIdentifier(table, 'table');
    if (!(await tableExists(client, schema, table))) {
      missing.push(`${schema}.${table}`);
    }
  }
  if (missing.length === 0) {
    return;
  }
  const listed = missing.join(', ');
  const noun = listName === 'appendOnlyTables' ? 'Append-only table' : 'Prunable table';
  const where =
    listName === 'appendOnlyTables' ? migrationJson : `${migrationJson} under ${listName}`;
  throw new MigrationError(
    missing.length === 1
      ? `${noun} ${listed} listed in ${where} does not exist.`
      : `${noun}s ${listed} listed in ${where} do not exist.`,
  );
}

async function tableExists(client: PoolClient, schema: string, table: string): Promise<boolean> {
  const exists = await client.query<{ exists: boolean }>(
    `select exists(
       select 1 from information_schema.tables
       where table_schema = $1 and table_name = $2
     ) as exists`,
    [schema, table],
  );
  return exists.rows[0]?.exists === true;
}
