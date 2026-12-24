import { Client } from 'pg';
import { rowLevelSecuritySql, type RowOwnership } from '@loomtiq/tenancy';

/** One policy as PostgreSQL holds it, which is not the text it was given. */
export interface LivePolicy {
  /** `schema.table`. */
  readonly table: string;
  readonly name: string;
  readonly command: string;
  readonly roles: string;
  readonly using: string | null;
  readonly check: string | null;
}

const PROBE = { schema: 'policy_probe', table: 'subject' } as const;
const BREAKPOINT = '--> statement-breakpoint';

/**
 * Every permissive policy of the migrated database. PostgreSQL shows a row that any one of them
 * lets through, so a second one on a table would open it.
 */
export async function readPermissivePolicies(client: Client): Promise<LivePolicy[]> {
  const { rows } = await client.query<LivePolicy>(`
    select schemaname || '.' || tablename as "table", policyname as name,
           cmd as command, roles::text as roles, qual as "using", with_check as "check"
      from pg_policies
     where permissive = 'PERMISSIVE'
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
    for (const statement of rowLevelSecuritySql({ ...PROBE, ownership }).split(BREAKPOINT)) {
      await client.query(statement);
    }
    const policies = await readPermissivePolicies(client);
    const policy = policies.find(({ table }) => table === `${PROBE.schema}.${PROBE.table}`);
    if (!policy) {
      throw new Error(`The helper made no permissive policy for a ${ownership} table.`);
    }
    return policy;
  } finally {
    await client.query('rollback');
  }
}
