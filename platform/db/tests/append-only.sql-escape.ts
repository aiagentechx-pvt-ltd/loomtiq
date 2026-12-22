import { Pool } from 'pg';
import { ignoreAdminShutdown } from '../src/client';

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

export async function tryAppStatement(
  connectionString: string,
  statement: 'update' | 'delete' | 'truncate',
): Promise<string | null> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    if (statement === 'update') {
      await pool.query('update mig_log.event set id = id');
    } else if (statement === 'delete') {
      await pool.query('delete from mig_log.event');
    } else {
      await pool.query('truncate mig_log.event');
    }
    return null;
  } catch (error) {
    return errorCode(error);
  } finally {
    await pool.end();
  }
}

/** Runs one statement as the app role. Returns the SQLSTATE of a refusal, or null. */
export async function tryAppSql(connectionString: string, sql: string): Promise<string | null> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    await pool.query(sql);
    return null;
  } catch (error) {
    return errorCode(error);
  } finally {
    await pool.end();
  }
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return '';
}
