import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'pg';

const MIGRATIONS = resolve(__dirname, '../../infra/migrations');

/**
 * Runs one migration file again on the test database the way the runner does: in one
 * transaction, as the schema owner. That role is subject to row-level security, so a migration
 * that forgets the policy changes nothing here, as it would not on a real database.
 * The statements are split on the same breakpoint marker the runner uses.
 */
export async function rerunMigration(adminUrl: string, tag: string): Promise<void> {
  const statements = readFileSync(resolve(MIGRATIONS, `${tag}.sql`), 'utf8')
    .split('--> statement-breakpoint')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query('begin');
    await client.query('set local role "access_owner"');
    for (const statement of statements) {
      await client.query(statement);
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    await client.end();
  }
}

/** Plants grants as they stood before the permission actions changed, past the row-level policy. */
export async function plantGrants(
  adminUrl: string,
  rows: readonly { tenantId: string; roleId: string; actorId: string; key: string }[],
): Promise<void> {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    for (const row of rows) {
      await client.query(
        `insert into access.role_permission
           (id, tenant_id, created_by, updated_by, role_id, permission_key)
         values (gen_random_uuid(), $1, $2, $2, $3, $4)`,
        [row.tenantId, row.actorId, row.roleId, row.key],
      );
    }
  } finally {
    await client.end();
  }
}

/** Whether row-level security is still forced on the grant table. A migration must leave it so. */
export async function grantsForceRowSecurity(adminUrl: string): Promise<boolean> {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const result = await client.query<{ forced: boolean }>(
      `select c.relforcerowsecurity as forced
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'access' and c.relname = 'role_permission'`,
    );
    return result.rows[0]?.forced === true;
  } finally {
    await client.end();
  }
}
