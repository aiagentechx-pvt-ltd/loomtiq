import { createHash, randomUUID } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { hashPassword as betterAuthHash } from 'better-auth/crypto';
import { and, eq, like } from 'drizzle-orm';
import { ticketValuePrefix } from './change-ticket.js';
import { addOrganizationHost } from './host.js';
import { loadEnv } from './env.js';
import { currentDatabase, ensureDatabase } from './ensure-database.sql-escape.js';
import {
  createLogin,
  disableLogin,
  issueTemporaryPassword,
  provisionLogin,
  type Iam,
  type IdentityCheck,
} from './login.js';
import { configureHashPool, hashPassword, needsRehash, verifyPassword } from './password-hash.js';
import { changePassword, PasswordChangeError } from './password-change.js';
import { resolvePolicy, savePolicyLevel } from './policy.js';
import {
  account,
  oauthRefreshToken,
  organization,
  passwordHistory,
  login,
  session,
  signInAttempt,
  verification,
} from './schema.js';
import { startIam, type RunningIam } from './server.js';
import {
  acknowledgeSignInEvents,
  attemptKey,
  beginAttempt,
  discardAttempt,
  finishAttempt,
  MAX_DELIVERY_ATTEMPTS,
  takeSignInEvents,
} from './sign-in-attempts.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

const secret = 'local-only-iam-secret-change-me-now';
const audience = 'http://localhost:3000';

/** Client addresses are made unique to this run: attempts outlive it in the shared database and would count against the next. */
const runOctet = 20 + Math.floor(Math.random() * 200);
function addr(ip: string): string {
  return ip.startsWith('10.') ? `${runOctet}.${ip.slice(3)}` : ip;
}

/** Checking a password takes well under this, also on a busy machine. */
const CHECK_WAIT_MS = 4_000;
/** Long enough for the sign-in to reach the lock that the open transaction holds. */
const LOCK_WAIT_MS = 500;

interface Called {
  status: number;
  body: unknown;
  setCookie: string[];
}

describe('password rules, throttling and sign-in events (integration)', () => {
  let stopDatabase: (() => Promise<void>) | undefined;
  let running: RunningIam;
  let connect: string;
  let iam: Iam;
  const stamp = Date.now().toString(36);
  let counter = 0;

  beforeAll(async () => {
    const database = await openDatabase();
    const port = await freePort();
    connect = `http://127.0.0.1:${port}`;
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
        IAM_API_AUDIENCE: audience,
        IAM_TRUSTED_ORIGINS: connect,
        // The tests send the client's address as the last X-Forwarded-For entry, as one trusted proxy would.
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
    await running?.close();
    await stopDatabase?.();
  });

  interface Customer {
    id: string;
    host: string;
  }

  async function makeCustomer(): Promise<Customer> {
    counter += 1;
    const id = randomUUID();
    const host = `c${counter}-${stamp}.example.test`;
    await running.db.insert(organization).values({
      id,
      name: `Customer ${counter}`,
      slug: `rules-${counter}-${stamp}`,
      createdAt: new Date(),
    });
    await addOrganizationHost(running.db, id, host);
    return { id, host };
  }

  async function makeUser(
    customer: Customer,
    code: string,
    password: string,
  ): Promise<{ userId: string; code: string }> {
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

  function signIn(customer: Customer, code: string, password: string, ip = '10.0.0.1') {
    return call(connect, customer.host, '/api/auth/sign-in/employee-code', {
      body: { employeeCode: code, password },
      ip,
    });
  }

  function accountHash(userId: string): Promise<string> {
    return running.db
      .select({ hash: account.password })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
      .then((rows) => rows[0]?.hash ?? '');
  }

  const client = { ip: addr('10.9.9.9'), userAgent: 'vitest' };

  describe('hashing cost', () => {
    it('stores new passwords at the current cost', async () => {
      const customer = await makeCustomer();
      const user = await makeUser(customer, `NEW-${stamp}`, 'a-long-enough-password');
      expect(await accountHash(user.userId)).toMatch(/^scrypt\$131072\$8\$1\$/);
    });

    it('verifies a hash made at the old settings, then stores it at the new cost on the next sign-in', async () => {
      const customer = await makeCustomer();
      const user = await makeUser(customer, `OLD-${stamp}`, 'ignored-at-first');
      const legacy = await betterAuthHash('the old password');
      expect(needsRehash(legacy)).toBe(true);
      await running.db
        .update(account)
        .set({ password: legacy })
        .where(eq(account.userId, user.userId));

      const wrong = await signIn(customer, user.code, 'not the old password');
      expect(wrong.status).toBe(401);
      expect(await accountHash(user.userId)).toBe(legacy);

      const first = await signIn(customer, user.code, 'the old password');
      expect(first.status).toBe(200);
      const upgraded = await accountHash(user.userId);
      expect(upgraded).toMatch(/^scrypt\$131072\$8\$1\$/);

      const second = await signIn(customer, user.code, 'the old password');
      expect(second.status).toBe(200);
      expect(await accountHash(user.userId)).toBe(upgraded);
    });
  });

  describe('throttling', () => {
    it('slows a guessed account after the policy attempts, with the same refusal as a wrong password', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 3, 'throttle.windowMinutes': 15 });
      const user = await makeUser(customer, `GUESS-${stamp}`, 'the-right-password');
      const first = await signIn(customer, user.code, 'wrong-1');
      for (const attempt of ['wrong-2', 'wrong-3']) {
        expect((await signIn(customer, user.code, attempt)).status).toBe(401);
      }
      const throttled = await signIn(customer, user.code, 'the-right-password');
      expect(throttled.status).toBe(401);
      expect(throttled.body).toEqual(first.body);
      expect(throttled.setCookie).toEqual([]);
    });

    it('treats an unknown code exactly like a known one: same refusal, same count, same row', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 3, 'throttle.windowMinutes': 15 });
      const known = await makeUser(customer, `KNOWN-${stamp}`, 'the-right-password');
      const ghost = `GHOST-${stamp}`;
      const outcomes: Called[][] = [[], []];
      for (let i = 0; i < 5; i += 1) {
        outcomes[0]?.push(await signIn(customer, known.code, `wrong-${i}`, '10.1.0.1'));
        outcomes[1]?.push(await signIn(customer, ghost, `wrong-${i}`, '10.1.0.2'));
      }
      const [knownRuns, ghostRuns] = outcomes as [Called[], Called[]];
      expect(ghostRuns.map((run) => run.status)).toEqual(knownRuns.map((run) => run.status));
      expect(ghostRuns.map((run) => run.body)).toEqual(knownRuns.map((run) => run.body));
      // Throttled from the fourth attempt on, for the unknown code as for the known one.
      expect((await signIn(customer, known.code, 'the-right-password', '10.1.0.3')).status).toBe(
        401,
      );

      const rows = await running.db
        .select()
        .from(signInAttempt)
        .where(eq(signInAttempt.organizationId, customer.id));
      const byIp = (ip: string) => rows.filter((row) => row.ip === ip);
      expect(byIp(addr('10.1.0.1')).map((row) => row.outcome)).toEqual(
        byIp(addr('10.1.0.2')).map((row) => row.outcome),
      );
      expect(byIp(addr('10.1.0.1')).filter((row) => row.outcome === 'failure')).toHaveLength(3);
      expect(byIp(addr('10.1.0.2')).filter((row) => row.outcome === 'failure')).toHaveLength(3);
      // The code is kept as a digest: the typed text is nowhere in the table.
      expect(JSON.stringify(rows)).not.toContain(ghost);
    });

    it('does not tell an unknown host from a wrong password', async () => {
      const customer = await makeCustomer();
      const user = await makeUser(customer, `HOST-${stamp}`, 'the-right-password');
      const wrong = await signIn(customer, user.code, 'wrong');
      const stranger = await call(
        connect,
        `nobody-${stamp}.example.test`,
        '/api/auth/sign-in/employee-code',
        {
          body: { employeeCode: user.code, password: 'the-right-password' },
          ip: '10.2.0.1',
        },
      );
      expect(stranger.status).toBe(wrong.status);
      expect(stranger.body).toEqual(wrong.body);
    });

    it('throttles one client address that tries many accounts, and no other address or account', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 2, 'throttle.windowMinutes': 15 });
      const victim = await makeUser(customer, `VICTIM-${stamp}`, 'the-right-password');
      // Eight failures is the address limit (4 times the account limit).
      for (let i = 0; i < 8; i += 1) {
        expect((await signIn(customer, `spray-${i}-${stamp}`, 'guess', '10.3.0.1')).status).toBe(
          401,
        );
      }
      const fromSprayer = await signIn(customer, victim.code, 'the-right-password', '10.3.0.1');
      expect(fromSprayer.status).toBe(401);
      expect(hasSession(fromSprayer)).toBe(false);
      // The account itself was never guessed, and another address is not slowed.
      const fromElsewhere = await signIn(customer, victim.code, 'the-right-password', '10.3.0.2');
      expect(fromElsewhere.status).toBe(200);
    });

    it('does not let failures against many accounts lock out people who have not failed', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 1, 'throttle.windowMinutes': 15 });
      const worker = await makeUser(customer, `WORKER-${stamp}`, 'the-right-password');
      const limits = { attempts: 1, windowMinutes: 15 };
      const source = (ip: string, code: string) => ({
        organizationId: customer.id,
        accountKey: attemptKey(secret, customer.id, code),
        ip,
        userAgent: null,
      });
      for (let i = 0; i < 60; i += 1) {
        const bot = source(addr(`10.4.${Math.floor(i / 250)}.${i % 250}`), `bot-${i}`);
        const attempt = await beginAttempt(running.db, bot, limits);
        await finishAttempt(running.db, attempt.id, bot, {
          outcome: 'failure',
          category: 'unknown-code',
        });
      }
      const fresh = source(addr('10.4.9.1'), worker.code.toLowerCase());
      const clean = await beginAttempt(running.db, fresh, limits);
      expect(clean.throttled).toBe(false);
      await discardAttempt(running.db, clean.id);
      expect((await signIn(customer, worker.code, 'the-right-password', '10.4.9.1')).status).toBe(
        200,
      );
      // A client that is already failing is slowed while the customer is under attack.
      const failing = source(addr('10.4.0.1'), worker.code.toLowerCase());
      const slowed = await beginAttempt(running.db, failing, limits);
      expect(slowed.throttled).toBe(true);
      await discardAttempt(running.db, slowed.id);
    });

    it('waits longer after each further failure, never longer than the window, and then lets go', async () => {
      const customer = await makeCustomer();
      const limits = { attempts: 2, windowMinutes: 15 };
      const source = {
        organizationId: customer.id,
        accountKey: attemptKey(secret, customer.id, `wait-${stamp}`),
        ip: addr('10.5.0.1'),
        userAgent: null,
      };
      const start = new Date();
      const after = (ms: number) => new Date(start.getTime() + ms);
      /** One attempt at a time: it fails when it was let through, and is dropped when it had to wait. */
      const attemptAt = async (at: Date): Promise<boolean> => {
        const attempt = await beginAttempt(running.db, source, limits, at);
        if (attempt.throttled) {
          await discardAttempt(running.db, attempt.id);
        } else {
          await finishAttempt(
            running.db,
            attempt.id,
            source,
            { outcome: 'failure', category: 'wrong-password' },
            at,
          );
        }
        return attempt.throttled;
      };
      expect(await attemptAt(start)).toBe(false);
      expect(await attemptAt(start)).toBe(false);
      // Two failures are the limit: the next must wait ten seconds after the last.
      expect(await attemptAt(after(1_000))).toBe(true);
      expect(await attemptAt(after(9_000))).toBe(true);
      expect(await attemptAt(after(11_000))).toBe(false);
      // Three failures: twenty seconds now.
      expect(await attemptAt(after(11_000 + 19_000))).toBe(true);
      expect(await attemptAt(after(11_000 + 21_000))).toBe(false);
      // Once the window has passed, the account counts from zero.
      expect(await attemptAt(after(16 * 60_000))).toBe(false);
    });

    it('starts again from zero after a good sign-in', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 3, 'throttle.windowMinutes': 15 });
      const user = await makeUser(customer, `CLEAR-${stamp}`, 'the-right-password');
      await signIn(customer, user.code, 'wrong-1', '10.6.0.1');
      await signIn(customer, user.code, 'wrong-2', '10.6.0.1');
      expect((await signIn(customer, user.code, 'the-right-password', '10.6.0.2')).status).toBe(
        200,
      );
      await signIn(customer, user.code, 'wrong-3', '10.6.0.2');
      await signIn(customer, user.code, 'wrong-4', '10.6.0.2');
      expect((await signIn(customer, user.code, 'the-right-password', '10.6.0.3')).status).toBe(
        200,
      );
    });

    it('#148 TC1 does not delay the device where the owner signed in, while others are slowed', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 3, 'throttle.windowMinutes': 15 });
      const owner = await makeUser(customer, `DEVICE-${stamp}`, 'the-right-password');
      const first = await signIn(customer, owner.code, 'the-right-password', '10.8.0.1');
      expect(first.status).toBe(200);
      const device = (
        first.setCookie.find((line) => line.startsWith('lq_known_device=')) ?? ''
      ).split(';')[0];
      expect(device).toMatch(/^lq_known_device=.+/);
      for (let i = 0; i < 4; i += 1) {
        await signIn(customer, owner.code, `guess-${i}`, `10.8.1.${i}`);
      }
      const stranger = await signIn(customer, owner.code, 'the-right-password', '10.8.2.1');
      expect(stranger.status).toBe(401);
      const owned = await call(connect, customer.host, '/api/auth/sign-in/employee-code', {
        body: { employeeCode: owner.code, password: 'the-right-password' },
        ip: '10.8.0.1',
        headers: { cookie: device ?? '' },
      });
      expect(owned.status).toBe(200);
    });

    it('#148 TC3 still slows a known device by client address and by customer', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 2, 'throttle.windowMinutes': 15 });
      const owner = await makeUser(customer, `KNOWN-IP-${stamp}`, 'the-right-password');
      const first = await signIn(customer, owner.code, 'the-right-password', '10.8.3.1');
      const device = (
        first.setCookie.find((line) => line.startsWith('lq_known_device=')) ?? ''
      ).split(';')[0];
      const limits = { attempts: 2, windowMinutes: 15 };
      const known = (ip: string) => ({
        organizationId: customer.id,
        accountKey: attemptKey(secret, customer.id, owner.code.toLowerCase()),
        ip: addr(ip),
        userAgent: null,
        knownDevice: true,
      });
      // Eight failures is the address limit (4 times the account limit), against other accounts.
      for (let i = 0; i < 8; i += 1) {
        await signIn(customer, `spray-${i}-${stamp}`, 'guess', '10.8.3.1');
      }
      const sprayed = await call(connect, customer.host, '/api/auth/sign-in/employee-code', {
        body: { employeeCode: owner.code, password: 'the-right-password' },
        ip: '10.8.3.1',
        headers: { cookie: device ?? '' },
      });
      expect(sprayed.status).toBe(401);
      // The customer limit is fifty times the account limit, for clients that have already failed.
      for (let i = 0; i < 100; i += 1) {
        const bot = { ...known(`10.8.${10 + Math.floor(i / 200)}.${i % 200}`) };
        bot.accountKey = attemptKey(secret, customer.id, `bot-${i}`);
        const attempt = await beginAttempt(running.db, bot, limits);
        await finishAttempt(running.db, attempt.id, bot, {
          outcome: 'failure',
          category: 'unknown-code',
        });
      }
      await signIn(customer, `late-${stamp}`, 'guess', '10.8.5.1');
      const failing = await beginAttempt(running.db, known('10.8.5.1'), limits);
      expect(failing.throttled).toBe(true);
      await discardAttempt(running.db, failing.id);
    });

    it("keeps one customer's failures away from another customer with the same code", async () => {
      const one = await makeCustomer();
      const two = await makeCustomer();
      for (const customer of [one, two]) {
        await setPolicy(customer, { 'throttle.attempts': 2, 'throttle.windowMinutes': 15 });
      }
      const code = `SAME-${stamp}`;
      await makeUser(one, code, 'password-one-xx');
      await makeUser(two, code, 'password-two-xx');
      for (let i = 0; i < 3; i += 1) {
        await signIn(one, code, `wrong-${i}`, `10.7.0.${i}`);
      }
      expect((await signIn(one, code, 'password-one-xx', '10.7.1.1')).status).toBe(401);
      expect((await signIn(two, code, 'password-two-xx', '10.7.1.2')).status).toBe(200);
    });
  });

  describe('sign-in events', () => {
    it('records a success, each kind of failure with a category, and a throttled attempt once', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 2, 'throttle.windowMinutes': 15 });
      const user = await makeUser(customer, `EVENT-${stamp}`, 'the-right-password');
      const ghost = `NOONE-${stamp}`;
      await signIn(customer, ghost, 'x', '10.8.0.1');
      await signIn(customer, user.code, 'wrong-1', '10.8.0.2');
      expect((await signIn(customer, user.code, 'the-right-password', '10.8.0.3')).status).toBe(
        200,
      );
      await signIn(customer, user.code, 'wrong-2', '10.8.0.4');
      await signIn(customer, user.code, 'wrong-3', '10.8.0.4');
      await signIn(customer, user.code, 'the-right-password', '10.8.0.4');
      await signIn(customer, user.code, 'the-right-password', '10.8.0.4');

      const events = (
        await takeSignInEvents(running.db, { limit: 500, organizationIds: [customer.id] })
      ).filter((event) => event.organizationId === customer.id);
      const summary = events.map((event) => [event.outcome, event.category, event.userId === null]);
      expect(summary).toEqual([
        ['failure', 'unknown-code', true],
        ['failure', 'wrong-password', false],
        ['success', null, false],
        ['failure', 'wrong-password', false],
        ['failure', 'wrong-password', false],
        ['throttled', 'throttled', false],
      ]);
      expect(events[0]?.ip).toBe(addr('10.8.0.1'));
      expect(events[2]?.userId).toBe(user.userId);

      await acknowledgeSignInEvents(
        running.db,
        events.map((event) => event.id),
      );
      const rest = (
        await takeSignInEvents(running.db, { limit: 500, organizationIds: [customer.id] })
      ).filter((event) => event.organizationId === customer.id);
      expect(rest).toEqual([]);
    });

    it('IAM-D07 TC2 leaves the device id empty on an employee-code sign-in', async () => {
      const customer = await makeCustomer();
      const user = await makeUser(customer, `NODEV-${stamp}`, 'the-right-password');
      expect((await signIn(customer, user.code, 'the-right-password', '10.8.2.1')).status).toBe(
        200,
      );
      const events = (
        await takeSignInEvents(running.db, { limit: 500, organizationIds: [customer.id] })
      ).filter((event) => event.organizationId === customer.id);
      expect(events.map((event) => [event.outcome, event.deviceId])).toEqual([['success', null]]);
    });

    it('records a refusal after a verified password as access not active', async () => {
      const customer = await makeCustomer();
      const user = await makeUser(customer, `OFF-${stamp}`, 'the-right-password');
      await disableLogin(iam, user.userId);
      expect((await signIn(customer, user.code, 'the-right-password', '10.8.1.1')).status).toBe(
        403,
      );
      const events = (
        await takeSignInEvents(running.db, { limit: 500, organizationIds: [customer.id] })
      ).filter((event) => event.organizationId === customer.id);
      expect(events.map((event) => event.category)).toEqual(['access-not-active']);
    });

    const sessionsOf = (userId: string) =>
      running.db.select().from(session).where(eq(session.userId, userId));

    async function eventsOf(customer: Customer) {
      const events = await takeSignInEvents(running.db, {
        limit: 500,
        organizationIds: [customer.id],
      });
      return events.map((event) => [event.outcome, event.category]);
    }

    /** Runs `change` once, just before or just after the next session is stored. */
    async function runAround(
      moment: 'before' | 'after',
      change: () => Promise<unknown>,
    ): Promise<void> {
      const { internalAdapter } = await iam.auth.$context;
      const createSession = internalAdapter.createSession.bind(internalAdapter);
      vi.spyOn(internalAdapter, 'createSession').mockImplementationOnce(async (...input) => {
        if (moment === 'before') {
          await change();
        }
        const created = await createSession(...input);
        if (moment === 'after') {
          await change();
        }
        return created;
      });
    }

    describe('#1093 a login disabled while its sign-in is under way', () => {
      afterEach(() => {
        vi.restoreAllMocks();
      });

      it.each(['before', 'after'] as const)(
        '#1093 TC1 TC2 refuses the sign-in and keeps no session when it is disabled just %s the session is stored',
        async (moment) => {
          const customer = await makeCustomer();
          const user = await makeUser(customer, `DIS-${moment}-${stamp}`, 'the-right-password');
          await runAround(moment, () => disableLogin(iam, user.userId));

          const refused = await signIn(customer, user.code, 'the-right-password', '10.8.3.1');

          expect(refused.status).toBe(403);
          expect(refused.body).toMatchObject({ code: 'ACCESS_NOT_ACTIVE' });
          expect(refused.setCookie).toEqual([]);
          expect(await sessionsOf(user.userId)).toEqual([]);
          expect(await eventsOf(customer)).toEqual([['failure', 'access-not-active']]);
        },
      );

      it.each(['before', 'after'] as const)(
        '#1093 TC1 TC2 refuses the first password change and keeps no session when it is disabled just %s the session is stored',
        async (moment) => {
          const customer = await makeCustomer();
          const code = `DIS-FIRST-${moment}-${stamp}`;
          const created = await createLogin(iam, {
            organizationId: customer.id,
            loginId: code,
            name: 'First',
            identityCheck: deskCheck(),
          });
          const forced = await signIn(customer, code, created.temporaryPassword, '10.8.3.2');
          const { changeTicket } = forced.body as { changeTicket: string };
          await runAround(moment, () => disableLogin(iam, created.userId));

          const refused = await call(connect, customer.host, '/api/auth/sign-in/change-password', {
            body: { changeTicket, newPassword: 'a-brand-new-password' },
            ip: '10.8.3.2',
          });

          expect(refused.status).toBe(401);
          expect(refused.body).toMatchObject({ code: 'CHANGE_EXPIRED' });
          expect(refused.setCookie).toEqual([]);
          expect(await sessionsOf(created.userId)).toEqual([]);
          expect(await eventsOf(customer)).toEqual([]);
        },
      );

      it('#1093 TC3 lets two simultaneous sign-ins of an active login both succeed', async () => {
        const customer = await makeCustomer();
        const user = await makeUser(customer, `ACTIVE-${stamp}`, 'the-right-password');

        const answers = await Promise.all(
          ['10.8.3.3', '10.8.3.4'].map((ip) =>
            signIn(customer, user.code, 'the-right-password', ip),
          ),
        );

        expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
        expect(await sessionsOf(user.userId)).toHaveLength(2);
      });
    });

    describe('#1094 a password changed while a sign-in with the old one is under way', () => {
      afterEach(() => {
        vi.restoreAllMocks();
        configureHashPool(2, 64);
      });

      const reset = (userId: string) =>
        issueTemporaryPassword(iam, { userId, identityCheck: deskCheck() });

      async function newcomer(customer: Customer, code: string) {
        const created = await createLogin(iam, {
          organizationId: customer.id,
          loginId: code,
          name: 'Newcomer',
          identityCheck: deskCheck(),
        });
        return { code, ...created };
      }

      const ticketsOf = (userId: string) =>
        running.db
          .select()
          .from(verification)
          .where(like(verification.value, `${ticketValuePrefix(userId)}%`));

      it('#1094 TC1 refuses the old temporary password when a new one is issued after the check', async () => {
        const customer = await makeCustomer();
        const person = await newcomer(customer, `REISSUE-${stamp}`);
        let reissued = '';
        const transaction = running.db.transaction.bind(running.db);
        // The transaction that uses up the temporary password is the first one after the check.
        vi.spyOn(running.db, 'transaction').mockImplementationOnce(async (run, config) => {
          reissued = (await reset(person.userId)).temporaryPassword;
          return transaction(run, config);
        });

        const refused = await signIn(customer, person.code, person.temporaryPassword, '10.8.4.1');

        expect(refused.status).toBe(401);
        expect(refused.body).toMatchObject({ code: 'INVALID_LOGIN' });
        expect(await ticketsOf(person.userId)).toEqual([]);
        expect(await eventsOf(customer)).toEqual([['failure', 'temporary-expired']]);
        const accepted = await signIn(customer, person.code, reissued, '10.8.4.1');
        expect(accepted.body).toMatchObject({ mustChangePassword: true });
      });

      it('#1094 TC1 refuses the old temporary password when the new one is still being stored', async () => {
        const customer = await makeCustomer();
        const person = await newcomer(customer, `REISSUING-${stamp}`);
        const reissued = 'the-new-temporary-password';
        const hash = await hashPassword(reissued);

        let answer: Promise<Called> | undefined;
        await running.db.transaction(async (tx) => {
          await tx
            .update(login)
            .set({ temporaryConsumedAt: null, updatedAt: new Date() })
            .where(eq(login.userId, person.userId));
          await tx.update(account).set({ password: hash }).where(eq(account.userId, person.userId));
          // The transaction that uses up the temporary password is the first one after the check.
          const nextTransaction = vi.spyOn(running.db, 'transaction');
          answer = signIn(customer, person.code, person.temporaryPassword, '10.8.4.2');
          await vi.waitFor(() => expect(nextTransaction).toHaveBeenCalled(), CHECK_WAIT_MS);
          await delay(LOCK_WAIT_MS);
        });
        const refused = await answer;

        expect(refused?.status).toBe(401);
        expect(await ticketsOf(person.userId)).toEqual([]);
        expect(await eventsOf(customer)).toEqual([['failure', 'temporary-expired']]);
        const accepted = await signIn(customer, person.code, reissued, '10.8.4.2');
        expect(accepted.body).toMatchObject({ mustChangePassword: true });
      });

      it.each(['before', 'after'] as const)(
        '#1094 TC2 refuses the sign-in and keeps no session when the password is reset just %s the session is stored',
        async (moment) => {
          const customer = await makeCustomer();
          const user = await makeUser(customer, `RESET-${moment}-${stamp}`, 'the-right-password');
          await runAround(moment, () => reset(user.userId));

          const refused = await signIn(customer, user.code, 'the-right-password', '10.8.4.3');

          expect(refused.status).toBe(401);
          expect(refused.body).toMatchObject({ code: 'INVALID_LOGIN' });
          expect(refused.setCookie).toEqual([]);
          expect(await sessionsOf(user.userId)).toEqual([]);
          expect(await eventsOf(customer)).toEqual([['failure', 'wrong-password']]);
        },
      );

      it('#1094 TC2 keeps no session of a sign-in that finishes while the reset is being stored', async () => {
        const customer = await makeCustomer();
        const user = await makeUser(customer, `RESET-LATE-${stamp}`, 'the-right-password');
        const transaction = running.db.transaction.bind(running.db);
        const during: Called[] = [];
        // The reset first ends the sessions, then stores the new password in its second transaction.
        vi.spyOn(running.db, 'transaction')
          .mockImplementationOnce(transaction)
          .mockImplementationOnce(async (run, config) => {
            during.push(await signIn(customer, user.code, 'the-right-password', '10.8.4.9'));
            return transaction(run, config);
          });

        await reset(user.userId);

        expect(during.map((signedIn) => signedIn.status)).toEqual([200]);
        expect(await sessionsOf(user.userId)).toEqual([]);
      });

      it('#1094 TC2 refuses the first password change and keeps no session when the password is reset meanwhile', async () => {
        const customer = await makeCustomer();
        const person = await newcomer(customer, `RESET-FIRST-${stamp}`);
        const forced = await signIn(customer, person.code, person.temporaryPassword, '10.8.4.4');
        const { changeTicket } = forced.body as { changeTicket: string };
        await runAround('before', () => reset(person.userId));

        const refused = await call(connect, customer.host, '/api/auth/sign-in/change-password', {
          body: { changeTicket, newPassword: 'a-brand-new-password' },
          ip: '10.8.4.4',
        });

        expect(refused.status).toBe(401);
        expect(refused.body).toMatchObject({ code: 'CHANGE_EXPIRED' });
        expect(refused.setCookie).toEqual([]);
        expect(await sessionsOf(person.userId)).toEqual([]);
      });

      it("#1094 TC3 refuses a sign-in with the old password when the person's own change comes first", async () => {
        const customer = await makeCustomer();
        const user = await makeUser(customer, `OWN-${stamp}`, 'the-right-password');
        await runAround('before', () =>
          changePassword(iam, {
            userId: user.userId,
            currentPassword: 'the-right-password',
            newPassword: 'a-brand-new-password',
            keepRefreshToken: null,
            client,
          }),
        );

        const refused = await signIn(customer, user.code, 'the-right-password', '10.8.4.5');

        expect(refused.status).toBe(401);
        expect(await sessionsOf(user.userId)).toEqual([]);
      });

      it('#1094 TC4 lets two sign-ins succeed when one stores the same password at a new cost', async () => {
        const customer = await makeCustomer();
        const user = await makeUser(customer, `REHASH-${stamp}`, 'ignored');
        await running.db
          .update(account)
          .set({ password: await betterAuthHash('the-right-password') })
          .where(eq(account.userId, user.userId));
        const during: Called[] = [];
        await runAround('before', async () => {
          during.push(await signIn(customer, user.code, 'the-right-password', '10.8.4.6'));
          expect(needsRehash(await accountHash(user.userId))).toBe(false);
        });

        const answer = await signIn(customer, user.code, 'the-right-password', '10.8.4.7');

        expect([answer, ...during].map((signedIn) => signedIn.status)).toEqual([200, 200]);
        expect(await sessionsOf(user.userId)).toHaveLength(2);
      });

      it('#1094 TC5 answers busy and keeps no session when it cannot check whether the password changed', async () => {
        const customer = await makeCustomer();
        const user = await makeUser(customer, `RESET-BUSY-${stamp}`, 'the-right-password');
        await runAround('before', async () => {
          await reset(user.userId);
          configureHashPool(0, 0);
        });

        const refused = await signIn(customer, user.code, 'the-right-password', '10.8.4.8');

        expect(refused.status).toBe(503);
        expect(refused.body).toMatchObject({ code: 'SERVER_BUSY' });
        expect(await sessionsOf(user.userId)).toEqual([]);
        expect(await eventsOf(customer)).toEqual([]);
      });
    });

    it('records the sign-in that follows a forced change, and no event for an unknown host', async () => {
      const customer = await makeCustomer();
      const created = await createLogin(iam, {
        organizationId: customer.id,
        loginId: `FIRST-${stamp}`,
        name: 'First',
        identityCheck: deskCheck(),
      });
      const forced = await signIn(
        customer,
        `FIRST-${stamp}`,
        created.temporaryPassword,
        '10.8.2.1',
      );
      const ticket = (forced.body as { changeTicket: string }).changeTicket;
      const done = await call(connect, customer.host, '/api/auth/sign-in/change-password', {
        body: { changeTicket: ticket, newPassword: 'a-brand-new-password' },
        ip: '10.8.2.1',
      });
      expect(done.status).toBe(200);
      await call(connect, `nowhere-${stamp}.example.test`, '/api/auth/sign-in/employee-code', {
        body: { employeeCode: 'x', password: 'y' },
        ip: '10.8.2.2',
      });
      const events = (
        await takeSignInEvents(running.db, { limit: 500, organizationIds: [customer.id] })
      ).filter((event) => event.organizationId === customer.id);
      expect(events.map((event) => event.outcome)).toEqual(['success']);
      expect(events[0]?.userId).toBe(created.userId);
      // The unknown host was counted for the throttle but is no customer's event.
      const counted = await running.db
        .select()
        .from(signInAttempt)
        .where(eq(signInAttempt.ip, addr('10.8.2.2')));
      expect(counted).toHaveLength(1);
      expect(counted[0]?.organizationId).toBeNull();
    });
  });

  describe('forced change at first sign-in', () => {
    it('applies the policy rules and lists every rule that is not met', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, {
        'password.minLength': 12,
        'password.upper': true,
        'password.digit': true,
        'password.special': true,
      });
      const created = await createLogin(iam, {
        organizationId: customer.id,
        loginId: `RULES-${stamp}`,
        name: 'Rules',
        identityCheck: deskCheck(),
      });
      const forced = await signIn(
        customer,
        `RULES-${stamp}`,
        created.temporaryPassword,
        '10.9.0.1',
      );
      const ticket = (forced.body as { changeTicket: string }).changeTicket;
      const change = (newPassword: string) =>
        call(connect, customer.host, '/api/auth/sign-in/change-password', {
          body: { changeTicket: ticket, newPassword },
          ip: '10.9.0.1',
        });
      const refused = await change('abcdefgh');
      expect(refused.status).toBe(400);
      const body = refused.body as { code: string; message: string };
      expect(body.code).toBe('PASSWORD_TOO_SHORT');
      expect(body.message).toContain('at least 12 characters');
      expect(body.message).toContain('upper-case');
      expect(body.message).toContain('digit');
      expect(body.message).toContain('special');
      expect((await change('Meets-Every-Rule-9')).status).toBe(200);
    });

    it("keeps today's rules when the customer sets nothing", async () => {
      const customer = await makeCustomer();
      const created = await createLogin(iam, {
        organizationId: customer.id,
        loginId: `DEFAULT-${stamp}`,
        name: 'Default',
        identityCheck: deskCheck(),
      });
      expect(created.expiresAt.getTime() - Date.now()).toBeGreaterThan(23.9 * 3_600_000);
      const forced = await signIn(
        customer,
        `DEFAULT-${stamp}`,
        created.temporaryPassword,
        '10.9.1.1',
      );
      const ticket = (forced.body as { changeTicket: string }).changeTicket;
      const done = await call(connect, customer.host, '/api/auth/sign-in/change-password', {
        body: { changeTicket: ticket, newPassword: 'alllowercase' },
        ip: '10.9.1.1',
      });
      expect(done.status).toBe(200);
    });

    it('issues a temporary password for the hours the policy sets', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'password.temporaryHours': 2 });
      const created = await createLogin(iam, {
        organizationId: customer.id,
        loginId: `HOURS-${stamp}`,
        name: 'Hours',
        identityCheck: deskCheck(),
      });
      const hours = (created.expiresAt.getTime() - Date.now()) / 3_600_000;
      expect(hours).toBeGreaterThan(1.9);
      expect(hours).toBeLessThan(2.01);
      const reset = await issueTemporaryPassword(iam, {
        userId: created.userId,
        identityCheck: deskCheck(),
      });
      expect((reset.expiresAt.getTime() - Date.now()) / 3_600_000).toBeLessThan(2.01);
    });

    it('refuses a new password that was used before a reset', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'password.historyCount': 3 });
      const user = await makeUser(customer, `RESET-${stamp}`, 'my-old-real-password');
      const reset = await issueTemporaryPassword(iam, {
        userId: user.userId,
        identityCheck: deskCheck(),
      });
      const forced = await signIn(customer, user.code, reset.temporaryPassword, '10.9.2.1');
      const ticket = (forced.body as { changeTicket: string }).changeTicket;
      const change = (newPassword: string) =>
        call(connect, customer.host, '/api/auth/sign-in/change-password', {
          body: { changeTicket: ticket, newPassword },
          ip: '10.9.2.1',
        });
      const refused = await change('my-old-real-password');
      expect(refused.status).toBe(400);
      expect((refused.body as { code: string }).code).toBe('PASSWORD_REUSED');
      expect((await change('a-different-password')).status).toBe(200);
    });
  });

  describe('change password', () => {
    async function strictCustomer(extra: Record<string, number | boolean> = {}) {
      const customer = await makeCustomer();
      await setPolicy(customer, extra);
      return customer;
    }

    const attempt = (
      userId: string,
      currentPassword: string,
      newPassword: string,
      keepRefreshToken: string | null = null,
    ) => changePassword(iam, { userId, currentPassword, newPassword, keepRefreshToken, client });

    async function refusal(promise: Promise<void>): Promise<PasswordChangeError> {
      const error = await promise.then(
        () => null,
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(PasswordChangeError);
      return error as PasswordChangeError;
    }

    it('changes the password, and the old one stops working', async () => {
      const customer = await strictCustomer();
      const user = await makeUser(customer, `CHG-${stamp}`, 'the-first-password');
      await attempt(user.userId, 'the-first-password', 'the-second-password');
      expect((await signIn(customer, user.code, 'the-first-password', '10.10.0.1')).status).toBe(
        401,
      );
      expect((await signIn(customer, user.code, 'the-second-password', '10.10.0.2')).status).toBe(
        200,
      );
    });

    it('refuses a wrong current password without saying anything else, and leaves the password alone', async () => {
      const customer = await strictCustomer({ 'password.upper': true });
      const user = await makeUser(customer, `WRONG-${stamp}`, 'The-first-password1');
      const before = await accountHash(user.userId);
      // The new password breaks a rule too, but the wrong current password is all that is said.
      const error = await refusal(attempt(user.userId, 'not-my-password', 'short'));
      expect(error.code).toBe('current-password');
      expect(error.issues).toEqual([]);
      expect(await accountHash(user.userId)).toBe(before);
    });

    it('counts a wrong current password against the throttle, and then refuses even the right one', async () => {
      const customer = await strictCustomer({ 'throttle.attempts': 3 });
      const user = await makeUser(customer, `BRUTE-${stamp}`, 'the-first-password');
      for (let i = 0; i < 3; i += 1) {
        expect((await refusal(attempt(user.userId, `guess-${i}`, 'whatever-new-1'))).code).toBe(
          'current-password',
        );
      }
      const throttled = await refusal(
        attempt(user.userId, 'the-first-password', 'the-second-password'),
      );
      expect(throttled.code).toBe('current-password');
      expect(throttled.message).toBe('The current password is not correct.');
    });

    it('lists every rule that is not met', async () => {
      const customer = await strictCustomer({
        'password.minLength': 12,
        'password.upper': true,
        'password.lower': true,
        'password.digit': true,
        'password.special': true,
      });
      const user = await makeUser(customer, `ALL-${stamp}`, 'The-first-Password-1');
      const error = await refusal(attempt(user.userId, 'The-first-Password-1', 'abc'));
      expect(error.code).toBe('rules');
      expect(error.issues.map((item) => item.issue)).toEqual([
        'too-short',
        'no-upper',
        'no-digit',
        'no-special',
      ]);
      const same = await refusal(
        attempt(user.userId, 'The-first-Password-1', 'The-first-Password-1'),
      );
      expect(same.issues.map((item) => item.issue)).toEqual(['same-as-current']);
    });

    it('refuses a password used within the history count, and allows it after it ages out', async () => {
      const customer = await strictCustomer({ 'password.historyCount': 2 });
      const user = await makeUser(customer, `HIST-${stamp}`, 'password-aaaa');
      await attempt(user.userId, 'password-aaaa', 'password-bbbb');
      await attempt(user.userId, 'password-bbbb', 'password-cccc');
      for (const reused of ['password-aaaa', 'password-bbbb']) {
        const error = await refusal(attempt(user.userId, 'password-cccc', reused));
        expect(error.issues.map((item) => item.issue)).toEqual(['recently-used']);
      }
      await attempt(user.userId, 'password-cccc', 'password-dddd');
      // History holds bbbb and cccc now: aaaa has aged out.
      await attempt(user.userId, 'password-dddd', 'password-aaaa');
      const kept = await running.db
        .select()
        .from(passwordHistory)
        .where(eq(passwordHistory.userId, user.userId));
      expect(kept).toHaveLength(2);
    });

    it('stores hashes only, and nothing at all with a history count of 0', async () => {
      const customer = await strictCustomer({ 'password.historyCount': 1 });
      const user = await makeUser(customer, `HASH-${stamp}`, 'password-aaaa');
      await attempt(user.userId, 'password-aaaa', 'password-bbbb');
      const rows = await running.db
        .select()
        .from(passwordHistory)
        .where(eq(passwordHistory.userId, user.userId));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.hash).toMatch(/^scrypt\$/);
      expect(JSON.stringify(rows)).not.toContain('password-aaaa');

      const plain = await strictCustomer({ 'password.historyCount': 0 });
      const other = await makeUser(plain, `NOHIST-${stamp}`, 'password-aaaa');
      await attempt(other.userId, 'password-aaaa', 'password-bbbb');
      await attempt(other.userId, 'password-bbbb', 'password-aaaa');
      expect(
        await running.db
          .select()
          .from(passwordHistory)
          .where(eq(passwordHistory.userId, other.userId)),
      ).toEqual([]);
    });

    it("keeps one customer's history and rules away from another", async () => {
      const one = await strictCustomer({ 'password.historyCount': 5, 'password.minLength': 16 });
      const two = await strictCustomer({ 'password.minLength': 8 });
      const first = await makeUser(one, `ONE-${stamp}`, 'shared-password-1234');
      const second = await makeUser(two, `ONE-${stamp}`, 'shared-password-1234');
      await attempt(first.userId, 'shared-password-1234', 'another-password-5678');
      // The same text is in customer one's history, and is fine for the other customer's user.
      await attempt(second.userId, 'shared-password-1234', 'shared-password-12345');
      const rules = async (customer: Customer) =>
        (await resolvePolicy(running.db, customer.id, null)).values.password;
      expect(await rules(one)).toMatchObject({ minLength: 16, historyCount: 5 });
      expect(await rules(two)).toMatchObject({ minLength: 8, historyCount: 0 });
      await expect(attempt(randomUUID(), 'x', 'y')).rejects.toMatchObject({ code: 'user-missing' });
    });

    it('ends every other session and keeps the one that holds the kept refresh token', async () => {
      const customer = await strictCustomer();
      const user = await makeUser(customer, `SESS-${stamp}`, 'password-aaaa');
      const ctx = await running.auth.$context;
      const mine = await ctx.internalAdapter.createSession(user.userId);
      const other = await ctx.internalAdapter.createSession(user.userId);
      const stored = (raw: string) => createHash('sha256').update(raw).digest('base64url');
      for (const [raw, owner] of [
        [`raw-mine-${stamp}`, mine],
        [`raw-other-${stamp}`, other],
      ] as const) {
        await running.db.insert(oauthRefreshToken).values({
          token: stored(raw),
          clientId: 'loomtiq-web',
          sessionId: owner.id,
          scopes: ['openid', 'offline_access'],
          userId: user.userId,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 3_600_000),
        });
      }
      await attempt(user.userId, 'password-aaaa', 'password-bbbb', `raw-mine-${stamp}`);
      const sessions = await running.db
        .select({ id: session.id })
        .from(session)
        .where(eq(session.userId, user.userId));
      expect(sessions.map((row) => row.id)).toEqual([mine.id]);
      const tokens = await running.db
        .select({ token: oauthRefreshToken.token })
        .from(oauthRefreshToken)
        .where(eq(oauthRefreshToken.userId, user.userId));
      expect(tokens.map((row) => row.token)).toEqual([stored(`raw-mine-${stamp}`)]);
    });

    it('ends every session when the caller keeps none', async () => {
      const customer = await strictCustomer();
      const user = await makeUser(customer, `NONE-${stamp}`, 'password-aaaa');
      const ctx = await running.auth.$context;
      await ctx.internalAdapter.createSession(user.userId);
      await attempt(user.userId, 'password-aaaa', 'password-bbbb');
      expect(
        await running.db.select().from(session).where(eq(session.userId, user.userId)),
      ).toEqual([]);
    });
  });
  describe('Better Auth routes that would go around these checks', () => {
    it.each([
      '/api/auth/change-password',
      '/api/auth/set-password',
      '/api/auth/reset-password',
      '/api/auth/request-password-reset',
      '/api/auth/verify-password',
      '/api/auth/sign-in/email',
    ])('answers %s with 404', async (path) => {
      const customer = await makeCustomer();
      const response = await call(connect, customer.host, path, {
        body: { currentPassword: 'a', newPassword: 'b', password: 'c', email: 'x@y.z' },
        ip: '10.30.0.1',
      });
      expect(response.status).toBe(404);
    });
  });

  describe('the client address', () => {
    it('takes the address the trusted proxy added, whatever a client puts to its left', async () => {
      const customer = await makeCustomer();
      await call(connect, customer.host, '/api/auth/sign-in/employee-code', {
        body: { employeeCode: `ADDR-${stamp}`, password: 'x' },
        ip: `66.66.66.66, ${addr('10.31.0.1')}`,
        raw: true,
      });
      const rows = await running.db
        .select({ ip: signInAttempt.ip })
        .from(signInAttempt)
        .where(eq(signInAttempt.organizationId, customer.id));
      expect(rows.map((row) => row.ip)).toEqual([addr('10.31.0.1')]);
    });

    it('ignores X-Forwarded-For altogether when no proxy is trusted', async () => {
      const port = await freePort();
      const direct = await startIam(
        loadEnv({
          NODE_ENV: 'development',
          IAM_PORT: String(port),
          IAM_DATABASE_URL: running.env.IAM_DATABASE_URL,
          BETTER_AUTH_SECRET: secret,
          IAM_BASE_URL: `http://127.0.0.1:${port}`,
          IAM_WEB_CLIENT_ID: 'loomtiq-web',
          IAM_DISPLAY_NAME: 'loomtiq',
          IAM_WEB_REDIRECT_URIS: `http://127.0.0.1:${port}/oidc-callback`,
          IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `http://127.0.0.1:${port}/signed-out`,
          IAM_API_AUDIENCE: audience,
          IAM_TRUSTED_ORIGINS: `http://127.0.0.1:${port}`,
          IAM_SEED_LOGIN_ID: 'EMP-0001',
          IAM_SEED_HOSTS: '127.0.0.1',
          IAM_SEED_PASSWORD: 'seed-password',
          IAM_SEED_ORG_SLUG: 'demo',
          IAM_SEED_ORG_NAME: 'Demo',
        }),
      );
      try {
        const customer = await makeCustomer();
        await setPolicy(customer, { 'throttle.attempts': 2, 'throttle.windowMinutes': 15 });
        const victim = await makeUser(customer, `SPOOF-${stamp}`, 'the-right-password');
        const send = (code: string, password: string, forwarded: string) =>
          call(`http://127.0.0.1:${port}`, customer.host, '/api/auth/sign-in/employee-code', {
            body: { employeeCode: code, password },
            ip: forwarded,
            raw: true,
          });
        // Eight failures, each claiming a different address: they all come from this socket.
        for (let i = 0; i < 8; i += 1) {
          const reply = await send(`spray-${i}-${stamp}`, 'guess', `203.0.113.${i + 1}`);
          expect(reply.status).toBe(401);
        }
        const refused = await send(victim.code, 'the-right-password', '198.51.100.77');
        expect(refused.status).toBe(401);
        expect(hasSession(refused)).toBe(false);
        const rows = await running.db
          .select({ ip: signInAttempt.ip })
          .from(signInAttempt)
          .where(eq(signInAttempt.organizationId, customer.id));
        expect(new Set(rows.map((row) => row.ip))).toEqual(new Set(['127.0.0.1']));
      } finally {
        await direct.close();
        // These attempts all came from this machine, as do the other specs in this database: leave none behind.
        await running.db.delete(signInAttempt).where(eq(signInAttempt.ip, '127.0.0.1'));
      }
    });
  });

  describe('parallel guesses', () => {
    it('checks at most the policy attempts of parallel wrong passwords at sign-in', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 3, 'throttle.windowMinutes': 15 });
      const user = await makeUser(customer, `RACE-${stamp}`, 'the-right-password');
      const replies = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          signIn(customer, user.code, `guess-${i}`, `10.32.0.${i + 1}`),
        ),
      );
      expect(replies.every((reply) => reply.status === 401)).toBe(true);
      const checked = await running.db
        .select()
        .from(signInAttempt)
        .where(
          and(
            eq(signInAttempt.organizationId, customer.id),
            eq(signInAttempt.category, 'wrong-password'),
          ),
        );
      expect(checked.length).toBeLessThanOrEqual(3);
      // Attempts that see each other may all be refused: the limit is a ceiling, not a quota.
    });

    it('checks at most the policy attempts of parallel wrong current passwords', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 3, 'throttle.windowMinutes': 15 });
      const user = await makeUser(customer, `RACEC-${stamp}`, 'the-right-password');
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          changePassword(iam, {
            userId: user.userId,
            currentPassword: `guess-${i}`,
            newPassword: 'whatever-new-password',
            keepRefreshToken: null,
            client: { ip: addr(`10.33.0.${i + 1}`), userAgent: null },
          }).then(
            () => 'changed',
            (error: unknown) => (error instanceof PasswordChangeError ? error.code : 'other'),
          ),
        ),
      );
      expect(results.every((code) => code === 'current-password')).toBe(true);
      const checked = await running.db
        .select()
        .from(signInAttempt)
        .where(
          and(
            eq(signInAttempt.organizationId, customer.id),
            eq(signInAttempt.category, 'wrong-current-password'),
          ),
        );
      expect(checked.length).toBeLessThanOrEqual(3);
      // Attempts that see each other may all be refused: the limit is a ceiling, not a quota.
    });
  });

  describe('timing', () => {
    it('takes about as long for an unknown code, a current-format hash and an old-format hash', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 20, 'throttle.windowMinutes': 15 });
      const current = await makeUser(customer, `TCUR-${stamp}`, 'the-right-password');
      const old = await makeUser(customer, `TOLD-${stamp}`, 'ignored');
      await running.db
        .update(account)
        .set({ password: await betterAuthHash('the-right-password') })
        .where(eq(account.userId, old.userId));
      const median = (values: number[]) =>
        [...values].sort((x, y) => x - y)[Math.floor(values.length / 2)] ?? 0;
      const time = async (code: string, n: number) => {
        const started = performance.now();
        const reply = await signIn(customer, code, 'a-wrong-password', `10.34.${n}.1`);
        expect(reply.status).toBe(401);
        return performance.now() - started;
      };
      // Warm the hashing, then alternate so a slow moment lands on every kind alike.
      await time(current.code, 0);
      const samples: Record<string, number[]> = { current: [], old: [], unknown: [] };
      for (let round = 1; round <= 5; round += 1) {
        samples.current?.push(await time(current.code, round));
        samples.old?.push(await time(old.code, round));
        samples.unknown?.push(await time(`TGHOST-${round}-${stamp}`, round));
      }
      const medians = Object.values(samples).map(median);
      expect(Math.max(...medians) / Math.min(...medians)).toBeLessThan(1.5);
    });
  });

  describe('hashing under load', () => {
    it('answers 503 when the password checks are full, and never 500', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 20, 'throttle.windowMinutes': 15 });
      const user = await makeUser(customer, `BUSY-${stamp}`, 'the-right-password');
      configureHashPool(1, 0);
      try {
        const replies = await Promise.all(
          Array.from({ length: 5 }, (_, i) =>
            signIn(customer, user.code, `guess-${i}`, `10.35.0.${i + 1}`),
          ),
        );
        const statuses = replies.map((reply) => reply.status);
        expect(statuses.every((status) => status === 401 || status === 503)).toBe(true);
        expect(statuses).toContain(503);
        const busy = replies.find((reply) => reply.status === 503);
        expect(busy?.body).toMatchObject({ code: 'SERVER_BUSY' });
      } finally {
        configureHashPool(2, 64);
      }
    });

    it('does not hash at all for an attempt the throttle refuses', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 1, 'throttle.windowMinutes': 15 });
      const user = await makeUser(customer, `SKIP-${stamp}`, 'the-right-password');
      await signIn(customer, user.code, 'guess', '10.36.0.1');
      configureHashPool(1, 0);
      try {
        // With no room for a password check, a throttled attempt is still a plain 401, not a 503.
        const refused = await signIn(customer, user.code, 'the-right-password', '10.36.0.2');
        expect(refused.status).toBe(401);
      } finally {
        configureHashPool(2, 64);
      }
    });
  });

  describe('delivering sign-in events', () => {
    async function seedEvents(customer: Customer, n: number) {
      const source = (i: number) => ({
        organizationId: customer.id,
        accountKey: attemptKey(secret, customer.id, `code-${i}`),
        ip: addr(`10.37.0.${i + 1}`),
        userAgent: null,
      });
      for (let i = 0; i < n; i += 1) {
        const attempt = await beginAttempt(running.db, source(i), {
          attempts: 20,
          windowMinutes: 15,
        });
        await finishAttempt(running.db, attempt.id, source(i), {
          outcome: 'failure',
          category: 'unknown-code',
        });
      }
    }

    it('gives two readers different events, never the same one', async () => {
      const customer = await makeCustomer();
      await seedEvents(customer, 10);
      const [first, second] = await Promise.all([
        takeSignInEvents(running.db, { limit: 6, organizationIds: [customer.id] }),
        takeSignInEvents(running.db, { limit: 6, organizationIds: [customer.id] }),
      ]);
      const ids = [...first, ...second].map((event) => event.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toHaveLength(10);
    });

    it('offers a claimed event again after its claim ends, and stops after the limit', async () => {
      const customer = await makeCustomer();
      await seedEvents(customer, 1);
      const take = (now: Date) =>
        takeSignInEvents(running.db, { limit: 5, organizationIds: [customer.id], now });
      const start = new Date();
      expect(await take(start)).toHaveLength(1);
      expect(await take(new Date(start.getTime() + 30_000))).toEqual([]);
      for (let tries = 2; tries <= MAX_DELIVERY_ATTEMPTS; tries += 1) {
        expect(await take(new Date(start.getTime() + tries * 120_000))).toHaveLength(1);
      }
      // Tried the limit: left alone, so it cannot hold up the events behind it.
      expect(await take(new Date(start.getTime() + 100 * 120_000))).toEqual([]);
    });

    it('takes only the events of the customers it names', async () => {
      const mine = await makeCustomer();
      const other = await makeCustomer();
      await seedEvents(mine, 2);
      await seedEvents(other, 2);
      const taken = await takeSignInEvents(running.db, { limit: 50, organizationIds: [mine.id] });
      expect(taken).toHaveLength(2);
      expect(taken.every((event) => event.organizationId === mine.id)).toBe(true);
      expect(await takeSignInEvents(running.db, { limit: 5, organizationIds: [] })).toEqual([]);
    });

    it('does not offer an attempt that has not finished', async () => {
      const customer = await makeCustomer();
      const source = {
        organizationId: customer.id,
        accountKey: attemptKey(secret, customer.id, 'pending'),
        ip: addr('10.38.0.1'),
        userAgent: null,
      };
      await beginAttempt(running.db, source, { attempts: 20, windowMinutes: 15 });
      expect(
        await takeSignInEvents(running.db, { limit: 5, organizationIds: [customer.id] }),
      ).toEqual([]);
    });
  });

  describe('a second reset by the desk', () => {
    it('keeps the real previous password in the history, not the first temporary one', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'password.historyCount': 3 });
      const user = await makeUser(customer, `TWICE-${stamp}`, 'my-real-password');
      await issueTemporaryPassword(iam, { userId: user.userId, identityCheck: deskCheck() });
      await issueTemporaryPassword(iam, { userId: user.userId, identityCheck: deskCheck() });
      const rows = await running.db
        .select({ hash: passwordHistory.hash })
        .from(passwordHistory)
        .where(eq(passwordHistory.userId, user.userId));
      expect(rows).toHaveLength(1);
      expect(
        await verifyPassword({ hash: rows[0]?.hash ?? '', password: 'my-real-password' }),
      ).toBe(true);
    });
  });
  describe('round two of the review', () => {
    it("keeps one customer's failures from one address away from another customer's people", async () => {
      const one = await makeCustomer();
      const two = await makeCustomer();
      for (const customer of [one, two]) {
        await setPolicy(customer, { 'throttle.attempts': 2, 'throttle.windowMinutes': 15 });
      }
      const worker = await makeUser(two, `OTHER-${stamp}`, 'the-right-password');
      // Eight failures from one address at customer one: that address is slowed there.
      for (let i = 0; i < 8; i += 1) {
        await signIn(one, `spray-${i}-${stamp}`, 'guess', '10.40.0.1');
      }
      const slowed = await makeUser(one, `SLOWED-${stamp}`, 'the-right-password');
      expect((await signIn(one, slowed.code, 'the-right-password', '10.40.0.1')).status).toBe(401);
      // The same address, behind the same proxy, at another customer: not slowed.
      expect((await signIn(two, worker.code, 'the-right-password', '10.40.0.1')).status).toBe(200);
    });

    it('ignores an x-iam-peer header the client sends itself', async () => {
      const customer = await makeCustomer();
      await call(connect, customer.host, '/api/auth/sign-in/employee-code', {
        body: { employeeCode: `PEER-${stamp}`, password: 'x' },
        ip: '',
        raw: true,
        headers: { 'x-iam-peer': '9.9.9.9' },
      });
      const rows = await running.db
        .select({ ip: signInAttempt.ip })
        .from(signInAttempt)
        .where(eq(signInAttempt.organizationId, customer.id));
      expect(rows.map((row) => row.ip)).toEqual(['127.0.0.1']);
      await running.db.delete(signInAttempt).where(eq(signInAttempt.ip, '127.0.0.1'));
    });

    it('keeps one throttled row per customer and address a minute, however many codes it rotates', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 1, 'throttle.windowMinutes': 15 });
      // The address limit is four failures: after that every attempt from it is throttled.
      for (let i = 0; i < 20; i += 1) {
        await signIn(customer, `rotate-${i}-${stamp}`, 'guess', '10.41.0.1');
      }
      const rows = await running.db
        .select({ outcome: signInAttempt.outcome })
        .from(signInAttempt)
        .where(
          and(
            eq(signInAttempt.organizationId, customer.id),
            eq(signInAttempt.ip, addr('10.41.0.1')),
          ),
        );
      expect(rows.filter((row) => row.outcome === 'throttled')).toHaveLength(1);
      expect(rows.filter((row) => row.outcome === 'failure').length).toBeLessThanOrEqual(4);
      expect(rows.length).toBeLessThanOrEqual(5);
    });

    it('never leaves a failure against someone with the right password, old hash and a full pool included', async () => {
      const customer = await makeCustomer();
      await setPolicy(customer, { 'throttle.attempts': 20, 'throttle.windowMinutes': 15 });
      const user = await makeUser(customer, `OLDFULL-${stamp}`, 'ignored');
      await running.db
        .update(account)
        .set({ password: await betterAuthHash('the-right-password') })
        .where(eq(account.userId, user.userId));
      configureHashPool(1, 0);
      try {
        const replies = await Promise.all(
          Array.from({ length: 4 }, (_, i) =>
            signIn(customer, user.code, 'the-right-password', `10.42.0.${i + 1}`),
          ),
        );
        const statuses = replies.map((reply) => reply.status);
        expect(statuses.every((status) => status === 200 || status === 503)).toBe(true);
        const rows = await running.db
          .select({ outcome: signInAttempt.outcome, category: signInAttempt.category })
          .from(signInAttempt)
          .where(eq(signInAttempt.organizationId, customer.id));
        // Each answer left no failure row: a 200 is a success, a 503 left nothing.
        expect(rows.filter((row) => row.outcome === 'failure')).toEqual([]);
        expect(rows.filter((row) => row.outcome === 'success')).toHaveLength(
          statuses.filter((status) => status === 200).length,
        );
      } finally {
        configureHashPool(2, 64);
      }
      // The pool is free again: the next sign-in works, and moves the hash to the current cost.
      expect((await signIn(customer, user.code, 'the-right-password', '10.42.1.1')).status).toBe(
        200,
      );
      expect(needsRehash(await accountHash(user.userId))).toBe(false);
    });

    it('lets an empty acknowledgement remove old delivered rows', async () => {
      const customer = await makeCustomer();
      const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      const [row] = await running.db
        .insert(signInAttempt)
        .values({
          organizationId: customer.id,
          accountKey: attemptKey(secret, customer.id, 'old'),
          ip: addr('10.43.0.1'),
          outcome: 'success',
          occurredAt: old,
          deliveredAt: old,
        })
        .returning({ id: signInAttempt.id });
      await acknowledgeSignInEvents(running.db, []);
      const left = await running.db
        .select({ id: signInAttempt.id })
        .from(signInAttempt)
        .where(eq(signInAttempt.id, row?.id ?? ''));
      expect(left).toEqual([]);
    });
  });
});

function deskCheck(): IdentityCheck {
  return { checkedBy: 'desk', method: 'phone callback', checkedAt: new Date() };
}

function hasSession(called: Called): boolean {
  return called.setCookie.some((cookie) => cookie.includes('session_token'));
}

function call(
  connectBase: string,
  host: string,
  path: string,
  input: {
    body: Record<string, unknown>;
    ip: string;
    raw?: boolean;
    headers?: Record<string, string>;
  },
): Promise<Called> {
  const target = new URL(connectBase);
  const payload = JSON.stringify(input.body);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: target.hostname,
        port: target.port,
        path,
        method: 'POST',
        headers: {
          host,
          origin: connectBase,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          ...(input.ip === '' ? {} : { 'x-forwarded-for': input.raw ? input.ip : addr(input.ip) }),
          ...input.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: unknown = text;
          try {
            parsed = JSON.parse(text);
          } catch {
            // Not JSON.
          }
          resolve({
            status: res.statusCode ?? 0,
            body: parsed,
            setCookie: res.headers['set-cookie'] ?? [],
          });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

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
