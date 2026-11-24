import { escapeIdentifier, type Pool, type PoolClient } from 'pg';
import { Pool as PgPool } from 'pg';
import { ignoreAdminShutdown } from '../src/client';

export async function recreateDatabase(maintenanceUrl: string, name: string): Promise<void> {
  const pool = ignoreAdminShutdown(new PgPool({ connectionString: maintenanceUrl, max: 1 }));
  const ident = escapeIdentifier(name);
  try {
    await pool.query(`drop database if exists ${ident} with (force)`);
    await pool.query(`create database ${ident}`);
  } finally {
    await pool.end();
  }
}

export async function tableOwner(
  connectionString: string,
  schema: string,
  table: string,
): Promise<string | null> {
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ tableowner: string }>(
      'select tableowner from pg_tables where schemaname = $1 and tablename = $2',
      [schema, table],
    );
    return result.rows[0]?.tableowner ?? null;
  });
}

export async function tableExists(
  connectionString: string,
  schema: string,
  table: string,
): Promise<boolean> {
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ exists: boolean }>(
      'select exists(select 1 from information_schema.tables where table_schema = $1 and table_name = $2) as exists',
      [schema, table],
    );
    return result.rows[0]?.exists === true;
  });
}

export async function showTimeout(
  connectionString: string,
  setting: 'statement_timeout' | 'lock_timeout' | 'idle_in_transaction_session_timeout',
): Promise<string> {
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ value: string }>('select current_setting($1) as value', [
      setting,
    ]);
    return result.rows[0]?.value ?? '';
  });
}

export async function insertWidget(
  connectionString: string,
  id: string,
  name: string,
): Promise<void> {
  await withPool(connectionString, async (pool) => {
    await pool.query('insert into mig_alpha.widget (id, name) values ($1, $2)', [id, name]);
  });
}

export async function tryStatement(
  connectionString: string,
  statement: 'create-table' | 'create-schema' | 'insert-journal',
): Promise<string | null> {
  return withPool(connectionString, async (pool) => {
    try {
      if (statement === 'create-table') {
        await pool.query('create table mig_alpha.denied (id integer)');
      } else if (statement === 'create-schema') {
        await pool.query('create schema app_should_not');
      } else {
        await pool.query('insert into mig_alpha.schema_migration (tag, hash) values ($1, $2)', [
          'hack',
          'hack',
        ]);
      }
      return null;
    } catch (error) {
      return errorCode(error);
    }
  });
}

export async function migrationTags(connectionString: string, schema: string): Promise<string[]> {
  return withPool(connectionString, async (pool) => {
    const table = `${escapeIdentifier(schema)}.${escapeIdentifier('schema_migration')}`;
    const result = await pool.query<{ tag: string }>(`select tag from ${table} order by id`);
    return result.rows.map((row) => row.tag);
  });
}

async function withPool<T>(
  connectionString: string,
  run: (pool: Pool | PoolClient) => Promise<T>,
): Promise<T> {
  const pool = ignoreAdminShutdown(new PgPool({ connectionString, max: 1 }));
  try {
    return await run(pool);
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
