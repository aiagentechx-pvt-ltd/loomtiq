import { createAuth } from './auth.js';
import { createDatabase } from './db.js';
import {
  FIRST_OWNER_TEMPORARY_TTL_MS,
  loadDotEnv,
  loadEnv,
  loadFirstOwner,
  type IamEnv,
  type IamSeed,
} from './env.js';
import { migrateIam } from './migrate.js';
import { FirstOwnerExistsError, provisionCustomerLogin } from './seed.js';

export type ProvisionFirstOwnerResult = {
  orgSlug: string;
  loginId: string;
};

/**
 * Creates the first customer and its first login once. The password is temporary
 * (`mustChange`, 72 hours). Never prints the password.
 */
export async function provisionFirstOwner(
  env: IamEnv,
  firstOwner: IamSeed,
): Promise<ProvisionFirstOwnerResult> {
  const { pool, db } = createDatabase(env.IAM_DATABASE_URL, env.dbPool);
  try {
    await migrateIam(db);
    const auth = createAuth(db, env);
    await provisionCustomerLogin(
      { auth, db },
      {
        orgSlug: firstOwner.orgSlug,
        orgName: firstOwner.orgName,
        hosts: firstOwner.hosts,
        loginId: firstOwner.loginId,
        password: firstOwner.password,
        mustChange: true,
        temporaryExpiresAt: new Date(Date.now() + FIRST_OWNER_TEMPORARY_TTL_MS),
        mode: 'first-owner',
      },
    );
    return { orgSlug: firstOwner.orgSlug, loginId: firstOwner.loginId };
  } finally {
    await pool.end();
  }
}

function writeLine(stream: NodeJS.WritableStream, line: string): void {
  stream.write(`${line}\n`);
}

export async function runProvisionFirstOwnerCli(
  source: NodeJS.ProcessEnv = process.env,
  write: (line: string) => void = (line) => writeLine(process.stdout, line),
): Promise<ProvisionFirstOwnerResult> {
  const env = loadEnv(source);
  const firstOwner = loadFirstOwner(source);
  const result = await provisionFirstOwner(env, firstOwner);
  write(`organisation: ${result.orgSlug}`);
  write(`login: ${result.loginId}`);
  return result;
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && /provision-first-owner\.(ts|js|mjs|cjs)$/.test(entry));
}

if (isDirectRun()) {
  loadDotEnv();
  void runProvisionFirstOwnerCli().then(
    () => {
      process.exit(0);
    },
    (error: unknown) => {
      if (error instanceof FirstOwnerExistsError) {
        writeLine(process.stderr, error.message);
        process.exit(1);
      }
      const message = error instanceof Error ? error.message : String(error);
      writeLine(process.stderr, message);
      process.exit(1);
    },
  );
}
