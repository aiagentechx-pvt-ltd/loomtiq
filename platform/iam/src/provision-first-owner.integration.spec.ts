import { eq } from 'drizzle-orm';
import { createDatabase } from './db.js';
import { currentDatabase, ensureDatabase } from './ensure-database.sql-escape.js';
import {
  FIRST_OWNER_TEMPORARY_TTL_MS,
  loadEnv,
  loadFirstOwner,
  type IamEnv,
  type IamSeed,
} from './env.js';
import { FirstOwnerExistsError } from './seed.js';
import { account, login, organization, organizationHost } from './schema.js';
import { provisionFirstOwner } from './provision-first-owner.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

const secret = 'local-only-iam-secret-change-me-now';
const plainPassword = 'first-owner-plain-password';
const runKey = Date.now().toString(36);
const orgSlug = `firstco-${runKey}`;
const ownerHost = `app-${runKey}.example.com`;

describe('DEP-T02 provision first owner', () => {
  let stopDatabase: (() => Promise<void>) | undefined;
  let databaseUrl: string;
  let env: IamEnv;
  let firstOwner: IamSeed;

  beforeAll(async () => {
    const database = await openIamDatabase();
    databaseUrl = database.url;
    stopDatabase = database.stop;
    env = loadEnv({
      NODE_ENV: 'production',
      IAM_DATABASE_URL: databaseUrl,
      BETTER_AUTH_SECRET: secret,
      IAM_BASE_URL: 'https://iam.example.com',
      IAM_WEB_CLIENT_ID: 'loomtiq-web',
      IAM_DISPLAY_NAME: 'loomtiq',
      IAM_WEB_REDIRECT_URIS: 'https://app.example.com/auth/callback',
      IAM_WEB_POST_LOGOUT_REDIRECT_URIS: 'https://app.example.com/',
      IAM_API_AUDIENCE: 'https://api.example.com',
      IAM_TRUSTED_ORIGINS: 'https://iam.example.com,https://app.example.com',
      IAM_TRUSTED_PROXY_HOPS: '0',
    });
    firstOwner = loadFirstOwner({
      IAM_FIRST_OWNER_LOGIN_ID: 'OWN-0001',
      IAM_FIRST_OWNER_PASSWORD: plainPassword,
      IAM_FIRST_OWNER_ORG_SLUG: orgSlug,
      IAM_FIRST_OWNER_ORG_NAME: 'First Co',
      IAM_FIRST_OWNER_HOSTS: ownerHost,
    });
    expect(await currentDatabase(databaseUrl)).toBe(testDatabaseName(process.env));
  });

  afterAll(async () => {
    await stopDatabase?.();
  });

  it('DEP-T02 TC1 creates the organisation, hosts and one temporary login', async () => {
    const before = Date.now();
    const result = await provisionFirstOwner(env, firstOwner);
    expect(result).toEqual({ orgSlug, loginId: 'OWN-0001' });

    const { pool, db } = createDatabase(databaseUrl);
    try {
      const orgs = await db.select().from(organization).where(eq(organization.slug, orgSlug));
      expect(orgs).toHaveLength(1);
      const createdOrg = orgs[0];
      if (!createdOrg) {
        throw new Error('expected an organisation row');
      }
      expect(createdOrg.name).toBe('First Co');

      const hosts = await db
        .select({ host: organizationHost.host })
        .from(organizationHost)
        .where(eq(organizationHost.organizationId, createdOrg.id));
      expect(hosts.map((row) => row.host)).toEqual([ownerHost]);

      const logins = await db
        .select()
        .from(login)
        .where(eq(login.organizationId, createdOrg.id));
      expect(logins).toHaveLength(1);
      const createdLogin = logins[0];
      if (!createdLogin) {
        throw new Error('expected a login row');
      }
      expect(createdLogin.loginId).toBe('OWN-0001');
      expect(createdLogin.mustChange).toBe(true);
      expect(createdLogin.temporaryExpiresAt).not.toBeNull();
      const expiresAt = createdLogin.temporaryExpiresAt?.getTime() ?? 0;
      expect(expiresAt).toBeGreaterThanOrEqual(before + FIRST_OWNER_TEMPORARY_TTL_MS - 5_000);
      expect(expiresAt).toBeLessThanOrEqual(Date.now() + FIRST_OWNER_TEMPORARY_TTL_MS);

      const hashes = await db
        .select({ password: account.password })
        .from(account)
        .where(eq(account.userId, createdLogin.userId));
      expect(hashes[0]?.password).toBeTruthy();
      expect(hashes[0]?.password).not.toBe(plainPassword);
    } finally {
      await pool.end();
    }
  });

  it('DEP-T02 TC2 refuses a second run and changes nothing', async () => {
    const { pool, db } = createDatabase(databaseUrl);
    try {
      const before = await db.select().from(login);
      try {
        await provisionFirstOwner(env, {
          ...firstOwner,
          loginId: 'OWN-0002',
          password: 'another-temporary-password',
        });
        throw new Error('expected first-owner to refuse');
      } catch (error) {
        expect(error).toBeInstanceOf(FirstOwnerExistsError);
        expect((error as FirstOwnerExistsError).message).toBe(
          `${orgSlug} already has logins; the first owner is created only once.`,
        );
      }
      const after = await db.select().from(login);
      expect(after).toEqual(before);
    } finally {
      await pool.end();
    }
  });
});

async function openIamDatabase(): Promise<{ url: string; stop: () => Promise<void> }> {
  const adminUrl = externalAdminUrl(process.env);
  if (adminUrl) {
    const url = await ensureDatabase(adminUrl, testDatabaseName(process.env));
    return { url, stop: async () => undefined };
  }
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const container = await new PostgreSqlContainer('postgres:18')
    .withDatabase(testDatabaseName(process.env))
    .withUsername('iam')
    .withPassword('iam')
    .start();
  return {
    url: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
  };
}
