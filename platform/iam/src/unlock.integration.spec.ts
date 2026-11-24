import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { and, eq } from 'drizzle-orm';
import { addOrganizationHost } from './host.js';
import { loadEnv } from './env.js';
import { currentDatabase, ensureDatabase } from './ensure-database.sql-escape.js';
import { disableLogin, provisionLogin, type Iam } from './login.js';
import { configureHashPool } from './password-hash.js';
import { savePolicyLevel } from './policy.js';
import { account, organization, signInAttempt } from './schema.js';
import { startIam, type RunningIam } from './server.js';
import { attemptKey, beginAttempt, finishAttempt, takeSignInEvents } from './sign-in-attempts.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';
import { checkUnlockPassword } from './unlock.js';

const secret = 'local-only-iam-secret-change-me-now';

/** Client addresses are made unique to this run: attempts outlive it in the shared database and would count against the next. */
const runOctet = 20 + Math.floor(Math.random() * 200);
function addr(ip: string): string {
  return `${runOctet}.${ip}`;
}

describe('unlocking a session: the password check (integration)', () => {
  let stopDatabase: (() => Promise<void>) | undefined;
  let running: RunningIam;
  let iam: Iam;
  const stamp = Date.now().toString(36);
  let counter = 0;

  beforeAll(async () => {
    const database = await openDatabase();
    const port = await freePort();
    const connect = `http://127.0.0.1:${port}`;
    running = await startIam(
      loadEnv({
        NODE_ENV: 'development',
        IAM_PORT: String(port),
        IAM_DATABASE_URL: database.url,
        BETTER_AUTH_SECRET: secret,
        IAM_BASE_URL: connect,
        IAM_WEB_CLIENT_ID: 'loomtiq-web',
        IAM_DISPLAY_NAME: 'loomtiq',
        IAM_WEB_REDIRECT_URIS: `${connect}/oidc-callback`,
        IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${connect}/signed-out`,
        IAM_API_AUDIENCE: 'http://localhost:3000',
        IAM_TRUSTED_ORIGINS: connect,
        IAM_TRUSTED_PROXY_HOPS: '1',
        IAM_SEED_LOGIN_ID: 'EMP-0001',
        IAM_SEED_HOSTS: '127.0.0.1',
        IAM_SEED_PASSWORD: 'seed-password',
        IAM_SEED_ORG_SLUG: 'demo',
        IAM_SEED_ORG_NAME: 'Demo',
      }),
    );
    expect(await currentDatabase(database.url)).toBe(testDatabaseName(process.env));
    iam = { auth: running.auth, db: running.db };
    stopDatabase = database.stop;
  });

  afterAll(async () => {
    configureHashPool(2, 64);
    await running?.close();
    await stopDatabase?.();
  });

  interface Customer {
    id: string;
  }

  async function makeCustomer(): Promise<Customer> {
    counter += 1;
    const id = randomUUID();
    await running.db.insert(organization).values({
      id,
      name: `Customer ${counter}`,
      slug: `unlock-${counter}-${stamp}`,
      createdAt: new Date(),
    });
    await addOrganizationHost(running.db, id, `u${counter}-${stamp}.example.test`);
    return { id };
  }

  async function makeUser(customer: Customer, code: string, password = 'the-right-password') {
    const { userId } = await provisionLogin(
      iam,
      { organizationId: customer.id, loginId: code, name: `User ${code}` },
      { password, mustChange: false, temporaryExpiresAt: null },
    );
    return { userId, code };
  }

  async function setPolicy(customer: Customer, patch: Record<string, number | boolean>) {
    const saved = await savePolicyLevel(running.db, {
      organizationId: customer.id,
      application: null,
      patch,
      expectedVersion: 0,
      updatedBy: 'test',
    });
    expect(saved).not.toBe('conflict');
  }

  function check(customer: Customer, userId: string, password: string, ip = '9.9.9') {
    return checkUnlockPassword(iam, {
      organizationId: customer.id,
      userId,
      password,
      client: { ip: addr(ip), userAgent: 'vitest' },
    });
  }

  function attempts(customer: Customer) {
    return running.db
      .select()
      .from(signInAttempt)
      .where(eq(signInAttempt.organizationId, customer.id));
  }

  it('accepts the right password, and records it as delivered so it is never a login event', async () => {
    const customer = await makeCustomer();
    const user = await makeUser(customer, `OK-${stamp}`);
    expect(await check(customer, user.userId, 'the-right-password')).toBe('ok');
    const [row, ...rest] = await attempts(customer);
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({ outcome: 'success', userId: user.userId });
    expect(row?.deliveredAt).not.toBeNull();
    const events = await takeSignInEvents(running.db, {
      limit: 10,
      organizationIds: [customer.id],
    });
    expect(events).toEqual([]);
  });

  it('clears the earlier wrong guesses once the right password is given', async () => {
    const customer = await makeCustomer();
    await setPolicy(customer, { 'throttle.attempts': 3, 'throttle.windowMinutes': 15 });
    const user = await makeUser(customer, `RST-${stamp}`);
    expect(await check(customer, user.userId, 'g1')).toBe('wrong');
    expect(await check(customer, user.userId, 'g2')).toBe('wrong');
    expect(await check(customer, user.userId, 'the-right-password')).toBe('ok');
    // Four wrong guesses in all, past the limit of three, but only two since the right password.
    expect(await check(customer, user.userId, 'g3')).toBe('wrong');
    expect(await check(customer, user.userId, 'g4')).toBe('wrong');
    expect(await check(customer, user.userId, 'the-right-password')).toBe('ok');
  });

  it('keys an IPv6 client by its /64, as the sign-in page does', async () => {
    const customer = await makeCustomer();
    const user = await makeUser(customer, `V6-${stamp}`);
    await checkUnlockPassword(iam, {
      organizationId: customer.id,
      userId: user.userId,
      password: 'nope',
      client: { ip: '2001:db8:1:2:aaaa:bbbb:cccc:dddd', userAgent: null },
    });
    const [row] = await attempts(customer);
    expect(row?.ip).toBe('2001:db8:1:2::/64');
  });

  it('answers wrong for a wrong password, and keeps the attempt for the security log', async () => {
    const customer = await makeCustomer();
    const user = await makeUser(customer, `BAD-${stamp}`);
    expect(await check(customer, user.userId, 'not-it')).toBe('wrong');
    const [kept, ...rest] = await attempts(customer);
    expect(rest).toHaveLength(0);
    expect(kept).toMatchObject({
      outcome: 'failure',
      category: 'wrong-unlock-password',
      userId: user.userId,
    });
    const events = await takeSignInEvents(running.db, {
      limit: 10,
      organizationIds: [customer.id],
    });
    expect(events.map((event) => [event.outcome, event.category])).toEqual([
      ['failure', 'wrong-unlock-password'],
    ]);
  });

  it('is throttled with the policy attempts, and then says no more than a wrong password', async () => {
    const customer = await makeCustomer();
    await setPolicy(customer, { 'throttle.attempts': 3, 'throttle.windowMinutes': 15 });
    const user = await makeUser(customer, `THR-${stamp}`);
    for (const guess of ['g1', 'g2', 'g3']) {
      expect(await check(customer, user.userId, guess)).toBe('wrong');
    }
    // The right password is refused as well, and it is not checked at all.
    expect(await check(customer, user.userId, 'the-right-password', '9.9.10')).toBe('wrong');
    const categories = (await attempts(customer)).map((row) => row.category);
    expect(categories.filter((category) => category === 'wrong-unlock-password')).toHaveLength(3);
    expect(categories).toContain('throttled');
  });

  it('shares the throttle with the sign-in page and the change of password: the same attempt rows', async () => {
    const customer = await makeCustomer();
    await setPolicy(customer, { 'throttle.attempts': 2, 'throttle.windowMinutes': 15 });
    const user = await makeUser(customer, `SHR-${stamp}`);
    // Two wrong guesses recorded as sign-in failures (the page's own rows) count against the unlock.
    const loginKey = `shr-${stamp}`;
    const source = {
      organizationId: customer.id,
      accountKey: attemptKey(secret, customer.id, loginKey),
      ip: addr('9.9.11'),
      userAgent: null,
    };
    for (let i = 0; i < 2; i += 1) {
      const attempt = await beginAttempt(running.db, source, { attempts: 2, windowMinutes: 15 });
      await finishAttempt(running.db, attempt.id, source, {
        outcome: 'failure',
        category: 'wrong-password',
        userId: user.userId,
      });
    }
    expect(await check(customer, user.userId, 'the-right-password', '9.9.12')).toBe('wrong');
  });

  it('never lets parallel guesses past the policy limit', async () => {
    const customer = await makeCustomer();
    await setPolicy(customer, { 'throttle.attempts': 3, 'throttle.windowMinutes': 15 });
    const user = await makeUser(customer, `RACE-${stamp}`);
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, i) => check(customer, user.userId, `guess-${i}`, `9.${i}.1`)),
    );
    expect(answers.every((answer) => answer === 'wrong')).toBe(true);
    const checked = (await attempts(customer)).filter(
      (row) => row.category === 'wrong-unlock-password',
    );
    expect(checked.length).toBeLessThanOrEqual(3);
    // The limit is a ceiling, not a quota: attempts that see each other may all be refused.
  });

  it('answers busy and records nothing when the password checks are full', async () => {
    const customer = await makeCustomer();
    await setPolicy(customer, { 'throttle.attempts': 20, 'throttle.windowMinutes': 15 });
    const user = await makeUser(customer, `BUSY-${stamp}`);
    configureHashPool(1, 0);
    try {
      const answers = await Promise.all(
        Array.from({ length: 5 }, (_, i) => check(customer, user.userId, `guess-${i}`, `9.${i}.2`)),
      );
      expect(answers.every((answer) => answer === 'wrong' || answer === 'busy')).toBe(true);
      expect(answers).toContain('busy');
    } finally {
      configureHashPool(2, 64);
    }
    // A refused check is not a guess: only the checks that ran are counted, and none is left unsettled.
    const rows = await attempts(customer);
    expect(rows.every((row) => row.category === 'wrong-unlock-password')).toBe(true);
    expect(rows.length).toBeLessThan(5);
  });

  it('does not hash for an attempt the throttle refuses, so a full pool still answers wrong, not busy', async () => {
    const customer = await makeCustomer();
    await setPolicy(customer, { 'throttle.attempts': 1, 'throttle.windowMinutes': 15 });
    const user = await makeUser(customer, `SKIP-${stamp}`);
    expect(await check(customer, user.userId, 'guess', '9.9.20')).toBe('wrong');
    configureHashPool(1, 0);
    try {
      expect(await check(customer, user.userId, 'the-right-password', '9.9.21')).toBe('wrong');
    } finally {
      configureHashPool(2, 64);
    }
  });

  it('refuses a user of another organisation, whatever the password', async () => {
    const mine = await makeCustomer();
    const theirs = await makeCustomer();
    const stranger = await makeUser(theirs, `FOR-${stamp}`);
    expect(await check(mine, stranger.userId, 'the-right-password')).toBe('wrong');
    // Nothing was written against the stranger's customer.
    expect(await attempts(theirs)).toHaveLength(0);
  });

  it('refuses a login that was disabled, and an unknown user, the same way', async () => {
    const customer = await makeCustomer();
    const user = await makeUser(customer, `OFF-${stamp}`);
    await disableLogin(iam, user.userId);
    expect(await check(customer, user.userId, 'the-right-password')).toBe('wrong');
    expect(await check(customer, randomUUID(), 'the-right-password')).toBe('wrong');
  });

  it('treats a user without a credential as wrong', async () => {
    const customer = await makeCustomer();
    const user = await makeUser(customer, `NOC-${stamp}`);
    await running.db
      .delete(account)
      .where(and(eq(account.userId, user.userId), eq(account.providerId, 'credential')));
    expect(await check(customer, user.userId, 'the-right-password')).toBe('wrong');
  });
});

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
    server.on('error', reject);
  });
}

async function openDatabase(): Promise<{ url: string; stop: () => Promise<void> }> {
  const adminUrl = externalAdminUrl(process.env);
  if (adminUrl) {
    return {
      url: await ensureDatabase(adminUrl, testDatabaseName(process.env)),
      stop: async () => undefined,
    };
  }
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const container = await new PostgreSqlContainer('postgres:18')
    .withDatabase(testDatabaseName(process.env))
    .withUsername('iam')
    .withPassword('iam')
    .start();
  return { url: container.getConnectionUri(), stop: async () => void (await container.stop()) };
}
