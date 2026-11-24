import { ignoreAdminShutdown } from '@loomtiq/db';
import { Pool } from 'pg';

export async function tablePrivileges(
  connectionString: string,
  schema: string,
  table: string,
): Promise<string[]> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    const result = await pool.query<{ privilege_type: string }>(
      `select privilege_type
       from information_schema.role_table_grants
       where grantee = 'loomtiq_app' and table_schema = $1 and table_name = $2
       order by privilege_type`,
      [schema, table],
    );
    return result.rows.map((row) => row.privilege_type);
  } finally {
    await pool.end();
  }
}

export async function countEntries(connectionString: string): Promise<number> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    const result = await pool.query<{ count: number }>(
      'select count(*)::int as count from audit.audit_entry',
    );
    return result.rows[0]?.count ?? 0;
  } finally {
    await pool.end();
  }
}

export async function jsonNullFlags(
  connectionString: string,
  fieldName: string,
): Promise<{ beforeAbsent: boolean; afterJsonNull: boolean } | null> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    const result = await pool.query<{ before_absent: boolean; after_json_null: boolean }>(
      `select before_value is null as before_absent,
              after_value = 'null'::jsonb as after_json_null
       from audit.audit_entry
       where field_name = $1`,
      [fieldName],
    );
    const row = result.rows[0];
    if (!row) {
      return null;
    }
    return { beforeAbsent: row.before_absent, afterJsonNull: row.after_json_null };
  } finally {
    await pool.end();
  }
}

export async function tryAppMutation(
  connectionString: string,
  statement: 'update' | 'delete' | 'truncate',
): Promise<string | null> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    if (statement === 'update') {
      await pool.query("update audit.audit_entry set actor_label = 'changed'");
    } else if (statement === 'delete') {
      await pool.query('delete from audit.audit_entry');
    } else {
      await pool.query('truncate audit.audit_entry');
    }
    return null;
  } catch (error) {
    return errorCode(error);
  } finally {
    await pool.end();
  }
}

export async function tryOwnerMutation(
  connectionString: string,
  tenantId: string,
  statement: 'update' | 'delete' | 'truncate',
): Promise<string | null> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('set local role audit_owner');
    await client.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    if (statement === 'update') {
      const result = await client.query("update audit.audit_entry set actor_label = 'changed'");
      if (result.rowCount === 0) {
        return 'no-row';
      }
    } else if (statement === 'delete') {
      const result = await client.query('delete from audit.audit_entry');
      if (result.rowCount === 0) {
        return 'no-row';
      }
    } else {
      await client.query('truncate audit.audit_entry');
    }
    await client.query('rollback');
    return null;
  } catch (error) {
    try {
      await client.query('rollback');
    } catch {
      // The failed statement already aborted the transaction.
    }
    return errorCode(error);
  } finally {
    client.release();
    await pool.end();
  }
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return '';
}
