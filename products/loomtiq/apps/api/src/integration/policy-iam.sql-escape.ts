import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool, escapeIdentifier } from 'pg';
import { createDatabase } from '@loomtiq/iam';
import { ignoreAdminShutdown } from '@loomtiq/db';

/** The only names this helper creates or drops: a database of its own, never a shared one. */
const SCRATCH = /^iam_policy_[a-f0-9]{8}$/;

function assertScratch(name: string): void {
  if (!SCRATCH.test(name)) {
    throw new Error(`refusing database ${name}`);
  }
}

export function scratchUrl(adminUrl: string, name: string): string {
  assertScratch(name);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

export async function createScratchDatabase(adminUrl: string, name: string): Promise<void> {
  assertScratch(name);
  const pool = ignoreAdminShutdown(new Pool({ connectionString: adminUrl, max: 1 }));
  try {
    await pool.query(`create database ${escapeIdentifier(name)}`);
  } finally {
    await pool.end();
  }
}

export async function dropScratchDatabase(adminUrl: string, name: string): Promise<void> {
  assertScratch(name);
  const pool = ignoreAdminShutdown(new Pool({ connectionString: adminUrl, max: 1 }));
  try {
    await pool.query(`drop database if exists ${escapeIdentifier(name)} with (force)`);
  } finally {
    await pool.end();
  }
}

/** Leaves exactly one organisation in the scratch IAM database: the tenant the test signs in to. */
export async function resetOrganisation(iamUrl: string, id: string): Promise<void> {
  assertScratch(new URL(iamUrl).pathname.slice(1));
  const pool = new Pool({ connectionString: iamUrl, max: 1 });
  try {
    await pool.query('delete from iam.policy');
    await pool.query('delete from iam.organization');
    await pool.query(
      'insert into iam.organization (id, name, slug, created_at) values ($1, $2, $2, now())',
      [id, `tenant-${id}`],
    );
  } finally {
    await pool.end();
  }
}

/** Applies IAM's own migrations from its folder, as `migrateIam` does: the package does not export it. */
export async function migrateScratchIam(iamUrl: string): Promise<void> {
  const iam = createDatabase(iamUrl);
  try {
    await migrate(iam.db, {
      migrationsFolder: resolve(__dirname, '../../../../../../platform/iam/migrations'),
      migrationsSchema: 'iam',
    });
  } finally {
    await iam.pool.end();
  }
}
