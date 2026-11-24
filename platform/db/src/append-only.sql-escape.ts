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
 * Fail when a name in `appendOnlyTables` was never created. `migrationJson`
 * is the module file that listed it.
 */
export async function assertAppendOnlyTablesExist(
  client: PoolClient,
  schema: string,
  tables: readonly string[],
  migrationJson: string,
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
  throw new MigrationError(
    missing.length === 1
      ? `Append-only table ${listed} listed in ${migrationJson} does not exist.`
      : `Append-only tables ${listed} listed in ${migrationJson} do not exist.`,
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
