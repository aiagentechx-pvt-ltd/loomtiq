/**
 * Create (or reset) the local app and IAM databases on a native PostgreSQL,
 * without Docker. Names and passwords come from `.env.example`. The cluster
 * superuser comes from `DB_ADMIN_URL` (never printed).
 *
 *   node tools/db/setup-native.mjs           # create if missing
 *   node tools/db/setup-native.mjs --reset   # drop and recreate (localhost only)
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Client, escapeIdentifier, escapeLiteral } = pg;

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function loadDotEnv(start = root) {
  let dir = start;
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) {
      applyEnvFile(readFileSync(candidate, 'utf8'));
      return;
    }
    const parent = join(dir, '..');
    if (parent === dir) {
      return;
    }
    dir = parent;
  }
}

function applyEnvFile(contents) {
  for (const line of contents.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const match = ENV_LINE.exec(line);
    if (!match) {
      continue;
    }
    const key = match[1];
    if (!key || process.env[key] !== undefined) {
      continue;
    }
    let value = match[2] ?? '';
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function readExampleEnv() {
  const path = join(root, '.env.example');
  if (!existsSync(path)) {
    throw new Error('.env.example was not found at the workspace root.');
  }
  const values = new Map();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = ENV_LINE.exec(line);
    if (!match) {
      continue;
    }
    let value = match[2] ?? '';
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values.set(match[1], value);
  }
  return values;
}

function parseTarget(label, raw) {
  if (!raw) {
    throw new Error(`${label} is missing from .env.example.`);
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${label} in .env.example must be a postgres connection string.`);
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error(`${label} in .env.example must use the postgres protocol.`);
  }
  const role = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!role || !password || !database) {
    throw new Error(`${label} in .env.example must include a username, password and database.`);
  }
  if (!IDENTIFIER.test(role) || !IDENTIFIER.test(database)) {
    throw new Error(`${label} in .env.example has a role or database name that is not a plain identifier.`);
  }
  return { role, password, database };
}

function requireAdminUrl() {
  const raw = process.env.DB_ADMIN_URL;
  if (raw === undefined || raw.trim() === '') {
    throw new Error(
      'DB_ADMIN_URL is required. Set it in your local .env to a postgres superuser URL on localhost (never commit the password).',
    );
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('DB_ADMIN_URL must be a postgres connection string.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('DB_ADMIN_URL must use the postgres protocol.');
  }
  return url;
}

function assertLocalHost(adminUrl) {
  const host = adminUrl.hostname.toLowerCase();
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `db:reset:native refuses to run against host ${host}. Only localhost, 127.0.0.1 and ::1 are allowed.`,
    );
  }
}

async function withAdminClient(adminUrl, run) {
  const client = new Client({ connectionString: adminUrl.toString() });
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function roleExists(client, role) {
  const result = await client.query('select 1 from pg_roles where rolname = $1', [role]);
  return result.rowCount > 0;
}

async function databaseExists(client, database) {
  const result = await client.query('select 1 from pg_database where datname = $1', [database]);
  return result.rowCount > 0;
}

async function ensureLoginRole(client, { role, password, superuser }) {
  if (await roleExists(client, role)) {
    return false;
  }
  const attributes = superuser
    ? `login superuser password ${escapeLiteral(password)}`
    : `login password ${escapeLiteral(password)}`;
  await client.query(`create role ${escapeIdentifier(role)} with ${attributes}`);
  return true;
}

async function ensureDatabase(client, { database, owner }) {
  if (await databaseExists(client, database)) {
    return false;
  }
  await client.query(
    `create database ${escapeIdentifier(database)} owner ${escapeIdentifier(owner)}`,
  );
  return true;
}

async function terminateDatabaseSessions(client, database) {
  await client.query(
    `select pg_terminate_backend(pid)
       from pg_stat_activity
      where datname = $1
        and pid <> pg_backend_pid()`,
    [database],
  );
}

async function dropDatabaseIfExists(client, database) {
  if (!(await databaseExists(client, database))) {
    return;
  }
  await terminateDatabaseSessions(client, database);
  await client.query(`drop database ${escapeIdentifier(database)}`);
}

async function ensureIamSchema(adminUrl, iam) {
  const iamUrl = new URL(adminUrl.toString());
  iamUrl.pathname = `/${iam.database}`;
  const client = new Client({ connectionString: iamUrl.toString() });
  try {
    await client.connect();
    const existing = await client.query('select 1 from pg_namespace where nspname = $1', [
      iam.database,
    ]);
    if (existing.rowCount === 0) {
      await client.query(
        `create schema ${escapeIdentifier(iam.database)} authorization ${escapeIdentifier(iam.role)}`,
      );
    }
    await client.query(`revoke all on database ${escapeIdentifier(iam.database)} from public`);
    await client.query(
      `grant connect, temporary on database ${escapeIdentifier(iam.database)} to ${escapeIdentifier(iam.role)}`,
    );
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function setup(adminUrl, app, iam) {
  const created = [];
  await withAdminClient(adminUrl, async (client) => {
    if (await ensureLoginRole(client, { ...app, superuser: true })) {
      created.push(`role ${app.role}`);
    }
    if (await ensureDatabase(client, { database: app.database, owner: app.role })) {
      created.push(`database ${app.database}`);
    }
    if (await ensureLoginRole(client, { ...iam, superuser: false })) {
      created.push(`role ${iam.role}`);
    }
    if (await ensureDatabase(client, { database: iam.database, owner: iam.role })) {
      created.push(`database ${iam.database}`);
    }
  });
  await ensureIamSchema(adminUrl, iam);
  if (created.length === 0) {
    console.log('Native database setup: nothing changed.');
    return;
  }
  console.log(`Native database setup created: ${created.join(', ')}.`);
}

async function reset(adminUrl, app, iam) {
  assertLocalHost(adminUrl);
  await withAdminClient(adminUrl, async (client) => {
    await dropDatabaseIfExists(client, app.database);
    await dropDatabaseIfExists(client, iam.database);
    await ensureLoginRole(client, { ...app, superuser: true });
    await ensureLoginRole(client, { ...iam, superuser: false });
    await ensureDatabase(client, { database: app.database, owner: app.role });
    await ensureDatabase(client, { database: iam.database, owner: iam.role });
  });
  await ensureIamSchema(adminUrl, iam);
  console.log(
    `Native database reset: recreated databases ${app.database} and ${iam.database}.`,
  );
}

async function main(argv) {
  loadDotEnv();
  const resetMode = argv.includes('--reset');
  const example = readExampleEnv();
  const app = parseTarget(
    'MIGRATION_DATABASE_URL',
    process.env.MIGRATION_DATABASE_URL || example.get('MIGRATION_DATABASE_URL'),
  );
  const iam = parseTarget(
    'IAM_DATABASE_URL',
    process.env.IAM_DATABASE_URL || example.get('IAM_DATABASE_URL'),
  );
  const adminUrl = requireAdminUrl();
  if (resetMode) {
    await reset(adminUrl, app, iam);
  } else {
    await setup(adminUrl, app, iam);
  }
}

main(process.argv.slice(2)).catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  // Never echo a connection string that may carry a password.
  console.error(message.replace(/postgresql:\/\/\S+/gi, 'postgresql://***'));
  process.exitCode = 1;
});
