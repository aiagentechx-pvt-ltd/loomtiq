import { Client } from 'pg';
import { rowLevelSecuritySql, type RowOwnership } from '@loomtiq/tenancy';

/** One policy as PostgreSQL holds it, which is not the text it was given. */
export interface LivePolicy {
  /** `schema.table`. */
  readonly table: string;
  readonly permissive: string;
  readonly command: string;
  readonly roles: string;
  readonly using: string;
  readonly check: string;
}

const PROBE = { schema: 'policy_probe', table: 'subject' } as const;
const STATEMENT_BREAK = '--> statement-breakpoint';

/** Every `tenant_isolation` policy of the migrated database. */
export async function readTenantPolicies(client: Client): Promise<LivePolicy[]> {
  const { rows } = await client.query<LivePolicy>(`
    select schemaname || '.' || tablename as "table", permissive, cmd as command,
           roles::text as roles, qual as "using", with_check as "check"
      from pg_policies
     where policyname = 'tenant_isolation'
     order by 1`);
  return rows;
}

/** The policy that the helper of today gives a table with this ownership; leaves nothing behind. */
export async function policyOfHelper(client: Client, ownership: RowOwnership): Promise<LivePolicy> {
  await client.query('begin');
  try {
    await client.query(`create schema ${PROBE.schema}`);
    await client.query(
      `create table ${PROBE.schema}.${PROBE.table} (tenant_id uuid, branch_id uuid, company_id uuid)`,
    );
    for (const statement of rowLevelSecuritySql({ ...PROBE, ownership }).split(STATEMENT_BREAK)) {
      await client.query(statement);
    }
    const policies = await readTenantPolicies(client);
    const policy = policies.find(({ table }) => table === `${PROBE.schema}.${PROBE.table}`);
    if (!policy) {
      throw new Error(`The helper made no tenant_isolation policy for a ${ownership} table.`);
    }
    return policy;
  } finally {
    await client.query('rollback');
  }
}
