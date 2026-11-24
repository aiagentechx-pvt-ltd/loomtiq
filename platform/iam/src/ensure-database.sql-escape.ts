import { escapeIdentifier } from 'pg';
import { Pool } from 'pg';

const identifierPattern = /^[a-z_][a-z0-9_]*$/;

/** Create `name` on the server in `adminUrl` when it is missing. Returns a URL for that database. */
export async function ensureDatabase(adminUrl: string, name: string): Promise<string> {
  assertIdentifier(name);
  const maintenance = maintenanceUrl(adminUrl, name);
  const pool = new Pool({ connectionString: maintenance, max: 1 });
  try {
    const existing = await pool.query<{ exists: boolean }>(
      'select exists(select 1 from pg_database where datname = $1) as exists',
      [name],
    );
    if (existing.rows[0]?.exists !== true) {
      await pool.query(`create database ${escapeIdentifier(name)}`);
    }
  } finally {
    await pool.end();
  }
  return databaseUrl(adminUrl, name);
}

export async function currentDatabase(connectionString: string): Promise<string> {
  const pool = new Pool({ connectionString, max: 1 });
  try {
    const result = await pool.query<{ name: string }>('select current_database() as name');
    return result.rows[0]?.name ?? '';
  } finally {
    await pool.end();
  }
}

export async function schemaExists(connectionString: string, schema: string): Promise<boolean> {
  assertIdentifier(schema);
  const pool = new Pool({ connectionString, max: 1 });
  try {
    const result = await pool.query<{ exists: boolean }>(
      'select exists(select 1 from pg_namespace where nspname = $1) as exists',
      [schema],
    );
    return result.rows[0]?.exists === true;
  } finally {
    await pool.end();
  }
}

function maintenanceUrl(adminUrl: string, databaseName: string): string {
  const url = new URL(adminUrl);
  const current = url.pathname.replace(/^\//, '');
  if (current === databaseName || current.length === 0) {
    url.pathname = '/postgres';
  }
  return url.toString();
}

function databaseUrl(adminUrl: string, databaseName: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

function assertIdentifier(name: string): void {
  if (!identifierPattern.test(name)) {
    throw new Error(`refusing database identifier ${name}`);
  }
}
