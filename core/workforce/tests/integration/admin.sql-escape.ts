import { ignoreAdminShutdown } from '@loomtiq/db';
import { Pool } from 'pg';

/**
 * Test-only statements run as the migration role, to prove what the database
 * itself refuses and to force a failure late in a write. Reviewed with the other
 * escape hatches.
 */
async function run(adminUrl: string, statements: readonly string[]): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: adminUrl, max: 1 }));
  try {
    for (const statement of statements) {
      await pool.query(statement);
    }
  } finally {
    await pool.end();
  }
}

const ENTITY = /^[a-z][a-z_]*$/;

/**
 * Run `work` while every audit insert for `entity` fails, which makes a write
 * fail after its business rows are written. The trigger is dropped in a
 * `finally`, so a failing test cannot leave it behind. `entity` is checked
 * against a whitelist pattern and quoted with `format('%L')` before it is used.
 */
export async function withFailingAudit(
  adminUrl: string,
  entity: string,
  work: () => Promise<void>,
): Promise<void> {
  if (!ENTITY.test(entity)) {
    throw new Error(`Not an audit entity name: ${entity}`);
  }
  try {
    await run(adminUrl, [
      `create or replace function audit.test_fail_audit() returns trigger language plpgsql as $$
       begin
         if new.entity = ${quoteLiteral(entity)} then
           raise exception 'forced failure after the write' using errcode = 'P0001';
         end if;
         return new;
       end; $$`,
      'drop trigger if exists test_fail_audit on audit.audit_entry',
      `create trigger test_fail_audit before insert on audit.audit_entry
       for each row execute function audit.test_fail_audit()`,
    ]);
    await work();
  } finally {
    await run(adminUrl, [
      'drop trigger if exists test_fail_audit on audit.audit_entry',
      'drop function if exists audit.test_fail_audit()',
    ]);
  }
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Run one statement as the migration role and return the error text, or null. */
export async function adminAttempt(adminUrl: string, statement: string): Promise<string | null> {
  try {
    await run(adminUrl, [statement]);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
