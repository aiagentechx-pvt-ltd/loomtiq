import { eq } from 'drizzle-orm';
import { date, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { createLocalJWKSet } from 'jose';
import {
  permissionKey,
  authorizeUrl,
  createAccessTokenVerifier,
  endSessionUrl,
  PermissionCatalogue,
  type OidcEndpoints,
  type TokenSet,
} from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import type { SecurityEventData } from '@loomtiq/contracts';
import type {
  EndSignInsRequest,
  IdentityDirectory,
  PolicyLevelData,
  UnlockCheckRequest,
  UnlockCheckResult,
} from '../../application/identity';
import { listSecurityEvents } from '../../application/security-events';
import type { AdminDeps, AdminPrincipal } from '../../application/admin';
import { SESSION_COOKIE, AccessService, readCookie } from '../../application/session';
import { permissions as accessPermissions } from '../../domain/permissions';
import { insertSession } from '../../infra/repository';
import { appUser, browserSession } from '../../infra/schema';
import { PRODUCT_KEY } from '../product-key';

/** The columns of the Workforce employee row the test needs. The table stays in workforce. */
const workforceEmployee = pgSchema('workforce').table('employee', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  code: text('code').notNull(),
  fullName: text('full_name').notNull(),
  designation: text('designation').notNull(),
  dateOfJoining: date('date_of_joining', { mode: 'string' }).notNull(),
  companyId: uuid('company_id').notNull(),
  homeBranchId: uuid('home_branch_id').notNull(),
  status: text('status').notNull(),
  statusReason: text('status_reason'),
  statusEffectiveOn: date('status_effective_on', { mode: 'string' }),
  createdBy: uuid('created_by').notNull(),
  updatedBy: uuid('updated_by').notNull(),
});

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const database = useTestDatabase();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

interface Seeded {
  id: string;
  tenantId: string;
  code: string;
}

const resolver: ScopeResolver = {
  async resolve() {
    return { branchIds: [], companyIds: [] };
  },
};

describe('sessions: states, one per channel, unlock and audit', () => {
  let issuer: TestIssuer;
  let sessions: AccessService;
  let adminDeps: AdminDeps;
  const clock = { at: new Date('2026-11-23T08:00:00.000Z') };
  const at = (offsetMs: number): Date =>
    new Date(Date.parse('2026-11-23T08:00:00.000Z') + offsetMs);
  let policy: Record<string, number | boolean> = {};
  let current: Seeded;
  let unlockAnswer: UnlockCheckResult = 'ok';
  /** The ID token's auth_time: undefined is now, a number is seconds since the epoch, null leaves it out. */
  let authTime: number | null | undefined;
  /** The `keep_signed_in` claim IAM would put in the ID token: undefined leaves it out. */
  let keepClaim: unknown;
  let unlockChecks: UnlockCheckRequest[] = [];
  let endedSignIns: EndSignInsRequest[] = [];
  let endSignInsFails = false;
  let signInCount = 0;
  let tenantA: string;
  let tenantB: string;
  let sessionsFactory: () => AccessService;

  const catalogue = new PermissionCatalogue();
  catalogue.register(accessPermissions);

  function policyLevel(): PolicyLevelData {
    const defaults: Record<string, number | boolean> = {
      idleMinutes: 5,
      absoluteHours: 12,
      warnSeconds: 60,
      singleSessionPerChannel: true,
      keepSignedInAllowed: true,
      ...policy,
    };
    return {
      id: uuidv7(),
      version: 1,
      updatedAt: new Date(),
      updatedBy: 'test',
      overrides: {},
      values: Object.fromEntries(
        Object.entries(defaults).map(([key, value]) => [key, { value, source: 'customer' }]),
      ),
    };
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const endpoints = endpointsFor(issuer.issuer);
    const redirectUri = `${webOrigin}/auth/callback`;
    const tokensFor = async (who: Seeded, nonce: string): Promise<TokenSet> => ({
      accessToken: await issuer.issueAccessToken({
        id: who.id,
        tenantId: who.tenantId,
        loginId: who.code,
      }),
      refreshToken: `refresh|${who.tenantId}|${who.id}|${who.code}|${signInCount++}`,
      idToken: await issuer.issueIdToken({
        subject: who.id,
        nonce,
        audience: clientId,
        authTime,
        keepSignedIn: keepClaim,
      }),
      expiresIn: 600,
    });
    const oidc = {
      authorizationUrl(input: { state: string; nonce: string; codeChallenge: string }) {
        return Promise.resolve(
          authorizeUrl(endpoints, {
            clientId,
            redirectUri,
            audience: issuer.audience,
            state: input.state,
            nonce: input.nonce,
            codeChallenge: input.codeChallenge,
          }),
        );
      },
      // The test passes the nonce as the code, so sign-ins that run together each get their own.
      exchangeCode(input: { code: string }): Promise<TokenSet> {
        return tokensFor(current, input.code);
      },
      async refresh(refreshToken: string): Promise<TokenSet> {
        const [, tenantId, id, code] = refreshToken.split('|');
        return {
          ...(await tokensFor({ id: id ?? '', tenantId: tenantId ?? '', code: code ?? '' }, '')),
          idToken: null,
        };
      },
      endSessionUrl(idToken: string) {
        return Promise.resolve(
          endSessionUrl(endpoints, {
            clientId,
            postLogoutRedirectUri: `${webOrigin}/`,
            idToken,
          }),
        );
      },
    };
    const identity = {
      readPolicy: () => Promise.resolve(policyLevel()),
      checkUnlockPassword: (input: UnlockCheckRequest) => {
        unlockChecks.push(input);
        return Promise.resolve(unlockAnswer);
      },
      endSignIns: (input: EndSignInsRequest) => {
        if (endSignInsFails) {
          return Promise.reject(new Error('IAM is down'));
        }
        endedSignIns.push(input);
        return Promise.resolve();
      },
    } as unknown as IdentityDirectory;
    const build = (): AccessService =>
      new AccessService({
        db: database.app,
        runtime: {
          databaseUrl: database.appUrl,
          issuer: issuer.issuer,
          audience: issuer.audience,
          clientId,
          redirectUri,
          postLogoutRedirectUri: `${webOrigin}/`,
          webOrigin,
          sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
          secureCookies: false,
          bootstrapOwner: false,
        },
        catalogue,
        resolver,
        verifier,
        oidc,
        productKey: PRODUCT_KEY,
        businessToday: () => Promise.resolve('2026-11-23'),
        identity,
        now: () => clock.at,
      });
    sessionsFactory = build;
    adminDeps = {
      db: database.app,
      catalogue,
      resolver,
      identity,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-23'),
    };
  });

  beforeEach(async () => {
    await database.reset();
    clock.at = at(0);
    policy = {};
    unlockAnswer = 'ok';
    authTime = undefined;
    keepClaim = undefined;
    unlockChecks = [];
    endedSignIns = [];
    endSignInsFails = false;
    signInCount = 0;
    // A new service for each test: it holds the policy it read for a short while.
    sessions = sessionsFactory();
    tenantA = uuidv7();
    tenantB = uuidv7();
  });

  /**
   * A person of one tenant. The user row is made by their first sign-in, as it is for anyone new, so
   * the tests seed nothing. A tenant is any id: the row-level policy keys on it alone.
   */
  function makeUser(tenant: string, code: string): Seeded {
    return { id: uuidv7(), tenantId: tenant, code };
  }

  /** The sign-in of one person, through the same two calls the browser makes. Returns the cookie header. */
  async function signIn(who: Seeded, options: { keep?: boolean } = {}): Promise<string> {
    current = who;
    keepClaim = options.keep === true ? true : undefined;
    const started = await sessions.beginSignIn();
    const authorize = new URL(started.url);
    const completed = await sessions.completeSignIn({
      oidcCookie: readCookie(started.cookie, 'loomtiq_oidc'),
      code: authorize.searchParams.get('nonce') ?? '',
      state: authorize.searchParams.get('state') ?? undefined,
      error: undefined,
    });
    const cookie = completed.cookies.find((value) => value.startsWith(`${SESSION_COOKIE}=`));
    if (!cookie) {
      throw new Error('The sign-in set no session cookie.');
    }
    return cookie.split(';')[0] ?? '';
  }

  function authenticate(cookie: string) {
    return sessions.authenticate({ headers: { cookie } });
  }

  function view(cookie: string) {
    return sessions.sessionView(readCookie(cookie, SESSION_COOKIE));
  }

  function unlock(cookie: string, password = 'the-password', ip = '203.0.113.7') {
    return sessions.unlock(
      readCookie(cookie, SESSION_COOKIE),
      { password },
      { ip, userAgent: 'vitest' },
    );
  }

  async function heartbeat(cookie: string): Promise<void> {
    await sessions.activity(await authenticate(cookie));
  }

  function rows(tenant: string, userId: string) {
    return withScopedTransaction(
      database.app,
      { tenantId: tenant, userId, assignment: { level: 'corporate' } },
      resolver,
      (tx) => tx.select().from(browserSession),
    );
  }

  async function events(tenant: string, activity?: string): Promise<SecurityEventData[]> {
    const principal: AdminPrincipal = {
      loginId: 'auditor',
      permissions: new Set(accessPermissions.map((item) => permissionKey(item))),
      auth: { tenantId: tenant, userId: uuidv7(), assignment: { level: 'corporate' } },
      scope: { branchIds: [], companyIds: [] },
    };
    const page = await listSecurityEvents(adminDeps, principal, {
      from: new Date(Date.now() - 86_400_000).toISOString(),
      to: new Date(Date.now() + 86_400_000).toISOString(),
      pageSize: 100,
      ...(activity ? { activity } : {}),
    });
    return page.data.rows;
  }

  describe('the states', () => {
    it('ends an idle session without "Keep me logged in", and a heartbeat moves the limit', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      clock.at = at(4 * MINUTE);
      await heartbeat(cookie);
      clock.at = at(8 * MINUTE + 59_000);
      expect(await authenticate(cookie)).toMatchObject({ userId: user.id });
      expect((await view(cookie)).state).toBe('active');
      // Nine minutes after sign-in is five after the heartbeat.
      clock.at = at(9 * MINUTE + 1000);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      expect((await view(cookie)).state).toBe('expired');
      // The end is recorded once, with its reason, whoever notices it.
      const ended = await events(tenantA, 'session-termination');
      expect(ended).toHaveLength(1);
      expect(ended[0]?.detail).toBe('Session ended after idle time');
    });

    it('does not count a read of the session, or any call but the heartbeat, as activity', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      clock.at = at(3 * MINUTE);
      await view(cookie);
      await authenticate(cookie);
      clock.at = at(5 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
    });

    it('locks an idle "Keep me logged in" session, refuses every call, and a heartbeat cannot open it', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user, { keep: true });
      clock.at = at(5 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-011' });
      const locked = await view(cookie);
      expect(locked).toMatchObject({
        state: 'locked',
        idleLimitSeconds: 300,
        warnAtSeconds: 240,
        keepSignedIn: true,
      });
      // The heartbeat is behind the same check, so it never reaches the write that counts activity.
      await expect(heartbeat(cookie)).rejects.toMatchObject({ code: 'AUTH-011' });
      clock.at = at(6 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-011' });
      const [stored] = await rows(tenantA, user.id);
      expect(stored?.lockedAt?.toISOString()).toBe(at(5 * MINUTE).toISOString());
      expect(stored?.lastActivityAt.toISOString()).toBe(at(0).toISOString());
    });

    it('records the lock once when several requests notice it together', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user, { keep: true });
      clock.at = at(10 * MINUTE);
      const results = await Promise.allSettled(
        Array.from({ length: 6 }, () => authenticate(cookie)),
      );
      expect(results.every((result) => result.status === 'rejected')).toBe(true);
      const locks = (await events(tenantA, 'activity')).filter((event) =>
        event.detail.startsWith('Screen locked'),
      );
      expect(locks).toHaveLength(1);
    });

    it('expires a session after the absolute lifetime in every state', async () => {
      policy = { idleMinutes: 480 };
      const active = makeUser(tenantA, 'E-active');
      const locked = makeUser(tenantA, 'E-locked');
      const activeCookie = await signIn(active, { keep: true });
      const lockedCookie = await signIn(locked, { keep: true });
      // The first person keeps working: a heartbeat at seven hours moves the idle limit past the lifetime.
      clock.at = at(7 * HOUR);
      await heartbeat(activeCookie);
      // The second leaves: idle time (eight hours here) locks the session.
      clock.at = at(8 * HOUR);
      await expect(authenticate(lockedCookie)).rejects.toMatchObject({ code: 'AUTH-011' });
      clock.at = at(12 * HOUR - MINUTE);
      expect((await view(activeCookie)).state).toBe('active');
      clock.at = at(12 * HOUR);
      await expect(authenticate(activeCookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      expect((await view(activeCookie)).state).toBe('expired');
      // A locked session expires too, and its password no longer opens it.
      expect((await view(lockedCookie)).state).toBe('expired');
      await expect(unlock(lockedCookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      expect(unlockChecks).toHaveLength(0);
      const reasons = (await events(tenantA, 'session-termination')).map((event) => event.detail);
      expect(reasons).toEqual([
        'Session ended at its maximum lifetime',
        'Session ended at its maximum lifetime',
      ]);
    });

    it('follows the policy: its idle limit, and the absolute lifetime', async () => {
      policy = { idleMinutes: 1, absoluteHours: 1, warnSeconds: 15 };
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      expect(await view(cookie)).toMatchObject({
        idleLimitSeconds: 60,
        warnAtSeconds: 45,
        absoluteExpiresAt: at(HOUR).toISOString(),
      });
      clock.at = at(MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
    });

    it('answers with the documented defaults when the policy sets nothing', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      expect(await view(cookie)).toEqual({
        state: 'active',
        idleLimitSeconds: 300,
        warnAtSeconds: 240,
        absoluteExpiresAt: at(12 * HOUR).toISOString(),
        keepSignedIn: false,
      });
    });
  });

  describe('keep me logged in', () => {
    it('is stored when the policy allows it', async () => {
      const user = makeUser(tenantA, 'E-1');
      await signIn(user, { keep: true });
      const [stored] = await rows(tenantA, user.id);
      expect(stored).toMatchObject({ keepSignedIn: true, channel: 'web' });
    });

    it('is refused when the policy does not offer it, and nothing is created', async () => {
      policy = { keepSignedInAllowed: false };
      const user = makeUser(tenantA, 'E-1');
      await expect(signIn(user, { keep: true })).rejects.toMatchObject({ code: 'AUTH-008' });
      expect(await rows(tenantA, user.id)).toHaveLength(0);
      // A sign-in without it still works.
      const cookie = await signIn(user);
      expect((await view(cookie)).keepSignedIn).toBe(false);
    });
  });

  describe('the keep_signed_in claim of the ID token', () => {
    it('is the only source: a claim that is not a boolean is refused and nothing is created', async () => {
      const user = makeUser(tenantA, 'E-1');
      keepClaim = 'true';
      const started = await sessions.beginSignIn();
      const authorize = new URL(started.url);
      current = user;
      await expect(
        sessions.completeSignIn({
          oidcCookie: readCookie(started.cookie, 'loomtiq_oidc'),
          code: authorize.searchParams.get('nonce') ?? '',
          state: authorize.searchParams.get('state') ?? undefined,
          error: undefined,
        }),
      ).rejects.toMatchObject({ code: 'AUTH-008' });
      expect(await rows(tenantA, user.id)).toHaveLength(0);
    });
  });

  describe('a code the provider gave without a password', () => {
    it('is refused when auth_time is before the sign-in began, and nothing is created', async () => {
      const user = makeUser(tenantA, 'E-1');
      // IAM answered from a session it already held: the time the password was typed is long past.
      authTime = Math.floor(Date.now() / 1000) - 3600;
      await expect(signIn(user)).rejects.toMatchObject({ code: 'AUTH-008' });
      expect(await rows(tenantA, user.id)).toHaveLength(0);
    });

    it('is refused when the ID token has no auth_time', async () => {
      const user = makeUser(tenantA, 'E-1');
      authTime = null;
      await expect(signIn(user)).rejects.toMatchObject({ code: 'AUTH-008' });
      expect(await rows(tenantA, user.id)).toHaveLength(0);
    });

    it('does not replace a locked session, and still lets a typed sign-in in', async () => {
      const user = makeUser(tenantA, 'E-1');
      const locked = await signIn(user, { keep: true });
      clock.at = at(6 * MINUTE);
      await expect(authenticate(locked)).rejects.toMatchObject({ code: 'AUTH-011' });
      authTime = Math.floor(Date.now() / 1000) - 3600;
      await expect(signIn(user)).rejects.toMatchObject({ code: 'AUTH-008' });
      expect((await view(locked)).state).toBe('locked');
      authTime = undefined;
      await signIn(user);
      await expect(authenticate(locked)).rejects.toMatchObject({ code: 'AUTH-012' });
    });
  });

  describe('one session per channel', () => {
    it('rejects the first session on its next call after a second sign-in, with AUTH-012', async () => {
      const user = makeUser(tenantA, 'E-1');
      const first = await signIn(user);
      expect(await authenticate(first)).toMatchObject({ userId: user.id });
      const second = await signIn(user);
      await expect(authenticate(first)).rejects.toMatchObject({ code: 'AUTH-012' });
      await expect(view(first)).rejects.toMatchObject({ code: 'AUTH-012' });
      await expect(unlock(first)).rejects.toMatchObject({ code: 'AUTH-012' });
      expect(await authenticate(second)).toMatchObject({ userId: user.id });
      const ended = await events(tenantA, 'session-termination');
      expect(ended).toHaveLength(1);
      expect(ended[0]?.detail).toBe(
        'Session ended: the employee signed in again on the same channel',
      );
      expect(ended[0]?.changes).toEqual([
        { label: 'Reason', before: null, after: 'Signed in again on the same channel' },
        { label: 'Channel', before: null, after: 'Web app' },
      ]);
    });

    it('#147 TC1 ends the refresh token of a replaced session at IAM, and only that one', async () => {
      const user = makeUser(tenantA, 'E-1');
      await signIn(user);
      expect(endedSignIns).toEqual([]);
      await signIn(user);
      expect(endedSignIns).toEqual([
        {
          organizationId: tenantA,
          userId: user.id,
          refreshTokens: [`refresh|${tenantA}|${user.id}|E-1|0`],
        },
      ]);
    });

    it('#147 TC2 signs the user in when IAM cannot end the replaced tokens', async () => {
      const user = makeUser(tenantA, 'E-1');
      await signIn(user);
      endSignInsFails = true;
      const second = await signIn(user);
      expect(await authenticate(second)).toMatchObject({ userId: user.id });
    });

    it('ends a locked session too, and signing out of an ended session writes no sign-out event', async () => {
      const user = makeUser(tenantA, 'E-1');
      const first = await signIn(user, { keep: true });
      clock.at = at(6 * MINUTE);
      await expect(authenticate(first)).rejects.toMatchObject({ code: 'AUTH-011' });
      await signIn(user);
      await expect(authenticate(first)).rejects.toMatchObject({ code: 'AUTH-012' });
      const out = await sessions.signOut(readCookie(first, SESSION_COOKIE));
      expect(out.url).toBe(`${webOrigin}/`);
      expect(await events(tenantA, 'logout')).toHaveLength(0);
      expect(await rows(tenantA, user.id)).toHaveLength(1);
    });

    it('leaves another person, and another tenant with the same employee code, alone', async () => {
      const mine = makeUser(tenantA, 'E-1');
      const colleague = makeUser(tenantA, 'E-2');
      const sameCode = makeUser(tenantB, 'E-1');
      const a = await signIn(mine);
      const b = await signIn(colleague);
      const c = await signIn(sameCode);
      await signIn(mine);
      await expect(authenticate(a)).rejects.toMatchObject({ code: 'AUTH-012' });
      expect(await authenticate(b)).toMatchObject({ userId: colleague.id });
      expect(await authenticate(c)).toMatchObject({ userId: sameCode.id });
      // The audit log of the other tenant has nothing of it.
      expect(await events(tenantB, 'session-termination')).toHaveLength(0);
      expect(await events(tenantA, 'session-termination')).toHaveLength(1);
    });

    it('does not end a session of another channel', async () => {
      const user = makeUser(tenantA, 'E-1');
      const mobile = uuidv7();
      // The first sign-in makes the user row that the other channel's session belongs to.
      await signIn(user);
      await withScopedTransaction(
        database.app,
        { tenantId: tenantA, userId: user.id, assignment: { level: 'corporate' } },
        resolver,
        (tx: AppDatabase) =>
          insertSession(tx, {
            id: mobile,
            tenantId: tenantA,
            userId: user.id,
            refreshTokenSeal: 'sealed',
            idTokenSeal: 'sealed',
            accessExpiresAt: at(HOUR),
            channel: 'mobile',
            keepSignedIn: false,
            at: at(0),
          }),
      );
      await signIn(user);
      await signIn(user);
      const stored = await rows(tenantA, user.id);
      expect(stored.find((row) => row.id === mobile)?.endedAt).toBeNull();
      expect(stored.filter((row) => row.channel === 'web' && row.endedAt === null)).toHaveLength(1);
    });

    it('keeps both sessions when the policy does not ask for one per channel', async () => {
      policy = { singleSessionPerChannel: false };
      const user = makeUser(tenantA, 'E-1');
      const first = await signIn(user);
      const second = await signIn(user);
      expect(await authenticate(first)).toMatchObject({ userId: user.id });
      expect(await authenticate(second)).toMatchObject({ userId: user.id });
      expect(await events(tenantA, 'session-termination')).toHaveLength(0);
    });

    it('leaves exactly one session when two sign-ins of one person run together', async () => {
      const user = makeUser(tenantA, 'E-1');
      current = user;
      const attempts = await Promise.all(
        Array.from({ length: 4 }, async () => {
          const started = await sessions.beginSignIn();
          const authorize = new URL(started.url);
          return sessions.completeSignIn({
            oidcCookie: readCookie(started.cookie, 'loomtiq_oidc'),
            code: authorize.searchParams.get('nonce') ?? '',
            state: authorize.searchParams.get('state') ?? undefined,
            error: undefined,
          });
        }),
      );
      expect(attempts).toHaveLength(4);
      const live = (await rows(tenantA, user.id)).filter((row) => row.endedAt === null);
      expect(live).toHaveLength(1);
    });
  });

  describe('unlock', () => {
    async function lockedSession(keep = true) {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user, { keep });
      clock.at = at(6 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-011' });
      return { user, cookie };
    }

    it('opens the session with the right password, returns the menu, and counts idle time again', async () => {
      const { user, cookie } = await lockedSession();
      const menu = await unlock(cookie, 'the-password', '198.51.100.4');
      expect(menu.user).toMatchObject({ id: user.id, loginId: 'E-1' });
      expect(unlockChecks).toEqual([
        {
          organizationId: tenantA,
          userId: user.id,
          password: 'the-password',
          client: { ip: '198.51.100.4', userAgent: 'vitest' },
        },
      ]);
      expect((await view(cookie)).state).toBe('active');
      expect(await authenticate(cookie)).toMatchObject({ userId: user.id });
      // Idle time counts from the unlock: five minutes later it locks again.
      clock.at = at(11 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-011' });
      // Newest first.
      const log = (await events(tenantA, 'activity')).map((event) => event.detail);
      expect(log).toEqual([
        'Screen locked after idle time',
        'Screen unlocked with the password',
        'Screen locked after idle time',
      ]);
    });

    it('refuses a wrong password as WRITE-001 on the password field, and stays locked', async () => {
      const { cookie } = await lockedSession();
      unlockAnswer = 'wrong';
      await expect(unlock(cookie, 'nope')).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'password', message: 'access.password.error.current' }],
      });
      expect((await view(cookie)).state).toBe('locked');
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-011' });
    });

    it('answers a busy password check as 503 and stays locked', async () => {
      const { cookie } = await lockedSession();
      unlockAnswer = 'busy';
      await expect(unlock(cookie)).rejects.toMatchObject({ status: 503 });
      expect((await view(cookie)).state).toBe('locked');
    });

    it('refuses an empty password before IAM is asked', async () => {
      const { cookie } = await lockedSession();
      await expect(unlock(cookie, '')).rejects.toMatchObject({ code: 'WRITE-001' });
      expect(unlockChecks).toHaveLength(0);
    });

    it('answers AUTH-007 for a session that expired, without asking IAM', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      clock.at = at(6 * MINUTE);
      await expect(unlock(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      expect(unlockChecks).toHaveLength(0);
    });

    it('answers AUTH-001 with no cookie, and for a cookie that is not ours', async () => {
      await expect(
        sessions.unlock(undefined, { password: 'x' }, { ip: '1', userAgent: null }),
      ).rejects.toMatchObject({ code: 'AUTH-001' });
      await expect(
        sessions.unlock('garbage', { password: 'x' }, { ip: '1', userAgent: null }),
      ).rejects.toMatchObject({ code: 'AUTH-001' });
    });

    it('records one unlock when two right passwords arrive together', async () => {
      const { cookie } = await lockedSession();
      const both = await Promise.all([unlock(cookie), unlock(cookie)]);
      expect(both).toHaveLength(2);
      const opened = (await events(tenantA, 'activity')).filter((event) =>
        event.detail.startsWith('Screen unlocked'),
      );
      expect(opened).toHaveLength(1);
    });

    it('refuses a deactivated user before IAM is asked, with AUTH-010, and writes no unlock event', async () => {
      const { user, cookie } = await lockedSession();
      await withScopedTransaction(
        database.app,
        { tenantId: tenantA, userId: user.id, assignment: { level: 'corporate' } },
        resolver,
        async (tx) => {
          await tx.update(appUser).set({ active: false }).where(eq(appUser.id, user.id));
        },
      );
      await expect(unlock(cookie)).rejects.toMatchObject({ code: 'AUTH-010' });
      expect(unlockChecks).toHaveLength(0);
      expect(await events(tenantA, 'activity')).toHaveLength(1);
    });

    it('refuses an employee Workforce has made inactive, before the exit consumer has run', async () => {
      const { user, cookie } = await lockedSession();
      await withScopedTransaction(
        database.app,
        { tenantId: tenantA, userId: user.id, assignment: { level: 'corporate' } },
        resolver,
        async (tx) => {
          await tx.insert(workforceEmployee).values({
            id: uuidv7(),
            tenantId: tenantA,
            code: 'E-1',
            fullName: 'Name of E-1',
            designation: 'Keeper',
            dateOfJoining: '2020-01-01',
            companyId: uuidv7(),
            homeBranchId: uuidv7(),
            status: 'inactive',
            statusReason: 'resigned',
            statusEffectiveOn: '2026-11-22',
            createdBy: user.id,
            updatedBy: user.id,
          });
        },
      );
      await expect(unlock(cookie)).rejects.toMatchObject({ code: 'AUTH-010' });
      expect(unlockChecks).toHaveLength(0);
      // Only the lock is in the log: no unlock was written.
      expect(await events(tenantA, 'activity')).toHaveLength(1);
    });

    it('returns the menu of an active session without asking for the password', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user, { keep: true });
      const menu = await unlock(cookie);
      expect(menu.user.id).toBe(user.id);
      expect(unlockChecks).toHaveLength(0);
    });

    it("cannot be used to open another tenant's session", async () => {
      const mine = makeUser(tenantA, 'E-1');
      const theirs = makeUser(tenantB, 'E-1');
      await signIn(mine, { keep: true });
      const stolen = await signIn(theirs, { keep: true });
      clock.at = at(6 * MINUTE);
      await expect(authenticate(stolen)).rejects.toMatchObject({ code: 'AUTH-011' });
      await unlock(stolen);
      // The check named the tenant of the cookie's own session, never another.
      expect(unlockChecks.map((check) => [check.organizationId, check.userId])).toEqual([
        [tenantB, theirs.id],
      ]);
      expect(await events(tenantA, 'activity')).toHaveLength(0);
    });
  });

  describe('audit events', () => {
    it('writes a sign-out, with its channel, and none for the heartbeat', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      for (let beat = 1; beat <= 20; beat += 1) {
        clock.at = at(beat * 10_000);
        await heartbeat(cookie);
      }
      expect(await events(tenantA, 'activity')).toHaveLength(0);
      await sessions.signOut(readCookie(cookie, SESSION_COOKIE));
      const out = await events(tenantA, 'logout');
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({
        employeeCode: 'E-1',
        activity: 'logout',
        detail: 'Signed out',
        changes: [{ label: 'Channel', before: null, after: 'Web app' }],
      });
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      expect(await rows(tenantA, user.id)).toHaveLength(0);
    });

    it('does not write an event for a read of the session', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      await view(cookie);
      expect(await events(tenantA)).toHaveLength(0);
    });

    it('signs a locked session out', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user, { keep: true });
      clock.at = at(6 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-011' });
      const out = await sessions.signOut(readCookie(cookie, SESSION_COOKIE));
      expect(out.url).toContain('id_token_hint=');
      expect(await events(tenantA, 'logout')).toHaveLength(1);
    });

    it("keeps the events of one tenant out of another's log", async () => {
      const a = makeUser(tenantA, 'E-1');
      const b = makeUser(tenantB, 'E-1');
      const cookieA = await signIn(a);
      await signIn(b);
      await sessions.signOut(readCookie(cookieA, SESSION_COOKIE));
      expect(await events(tenantA, 'logout')).toHaveLength(1);
      expect(await events(tenantB, 'logout')).toHaveLength(0);
    });
  });
});

function endpointsFor(iss: string): OidcEndpoints {
  return {
    issuer: iss,
    authorizationEndpoint: `${iss}/authorize`,
    tokenEndpoint: `${iss}/token`,
    endSessionEndpoint: `${iss}/end`,
    jwksUri: `${iss}/jwks`,
  };
}
