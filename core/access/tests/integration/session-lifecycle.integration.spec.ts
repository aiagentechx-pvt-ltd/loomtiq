import { listRecordHistory } from '@loomtiq/audit';
import { eq } from 'drizzle-orm';
import { date, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { createLocalJWKSet } from 'jose';
import {
  AuthError,
  AuthErrorCode,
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
import { SessionEndPass } from '../../application/session-end-pass';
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
const sessionKey = Buffer.from('local-only-session-key-32-bytes!');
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

/** A refresh that never answers is given up after this, so its test need not wait 10 seconds. */
const refreshLimitMs = vi.hoisted(() => 1_500);
vi.mock('../../application/iam-time-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../application/iam-time-limit')>()),
  IAM_REFRESH_LIMIT_MS: refreshLimitMs,
}));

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
  /** Runs when IAM is asked to end sign-ins. */
  let onEndSignIns: (() => void) | null = null;
  /** The tokens IAM was asked to keep while it ended the person's other sign-ins. */
  let keptRefreshTokens: (string | null)[] = [];
  let endSessionUrlFails = false;
  let signInCount = 0;
  /** The refresh tokens IAM would still accept. */
  const livingTokens = new Set<string>();
  /** When set, the answer to a refresh waits here. IAM has rotated the token by then. */
  let refreshAnswer: { onRotated: () => void; release: Promise<void> } | null = null;
  let refreshAtIam: (refreshToken: string) => Promise<TokenSet>;
  /** What a refresh answers in place of the person's own access token. */
  let refreshedAccessToken: string | null = null;
  /** True when the keys to check an access token with never arrive. */
  let accessCheckHangs = false;
  /** Tenants whose policy IAM cannot read. */
  let unreadablePolicies: string[] = [];
  let reports: string[] = [];
  let tenantA: string;
  let tenantB: string;
  let sessionsFactory: () => AccessService;
  /** One pass over both tenants, as the API runs it every hour. */
  let endPass: () => SessionEndPass;
  const runEndPass = () => endPass().runOnce();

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
    const tokensFor = async (who: Seeded, nonce: string): Promise<TokenSet> => {
      const refreshToken = `refresh|${who.tenantId}|${who.id}|${who.code}|${signInCount++}`;
      livingTokens.add(refreshToken);
      return {
        accessToken: await issuer.issueAccessToken({
          id: who.id,
          tenantId: who.tenantId,
          loginId: who.code,
        }),
        refreshToken,
        idToken: await issuer.issueIdToken({
          subject: who.id,
          nonce,
          audience: clientId,
          authTime,
          keepSignedIn: keepClaim,
        }),
        expiresIn: 600,
      };
    };
    refreshAtIam = async (refreshToken) => {
      if (!livingTokens.delete(refreshToken)) {
        throw new AuthError(AuthErrorCode.sessionEnded, 'The refresh token is refused.');
      }
      const [, tenantId, id, code] = refreshToken.split('|');
      const rotated = await tokensFor(
        { id: id ?? '', tenantId: tenantId ?? '', code: code ?? '' },
        '',
      );
      refreshAnswer?.onRotated();
      await refreshAnswer?.release;
      return {
        ...rotated,
        accessToken: refreshedAccessToken ?? rotated.accessToken,
        idToken: null,
      };
    };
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
      refresh: refreshAtIam,
      endSessionUrl(idToken: string) {
        if (endSessionUrlFails) {
          return Promise.reject(
            new AuthError(AuthErrorCode.providerFailed, 'The identity provider is down.'),
          );
        }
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
      readPolicy: ({ organizationId }: { organizationId: string }) =>
        unreadablePolicies.includes(organizationId)
          ? Promise.reject(new Error('IAM is down'))
          : Promise.resolve(policyLevel()),
      checkUnlockPassword: (input: UnlockCheckRequest) => {
        unlockChecks.push(input);
        return Promise.resolve(unlockAnswer);
      },
      endSignIns: (input: EndSignInsRequest) => {
        if (endSignInsFails) {
          return Promise.reject(new Error('IAM is down'));
        }
        endedSignIns.push(input);
        onEndSignIns?.();
        input.refreshTokens.forEach((token) => livingTokens.delete(token));
        return Promise.resolve();
      },
      endOtherSessions: (input: { keepRefreshToken: string | null }) => {
        keptRefreshTokens.push(input.keepRefreshToken);
        return Promise.resolve({ endedRefreshTokenIds: [] });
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
          sessionKey,
          secureCookies: false,
          bootstrapOwner: false,
        },
        catalogue,
        resolver,
        verifier: {
          ...verifier,
          verifyAccessToken: (token) =>
            accessCheckHangs ? new Promise(() => undefined) : verifier.verifyAccessToken(token),
        },
        oidc,
        productKey: PRODUCT_KEY,
        businessToday: () => Promise.resolve('2026-11-23'),
        identity,
        report: (message) => {
          reports.push(message);
        },
        now: () => clock.at,
      });
    sessionsFactory = build;
    endPass = () =>
      new SessionEndPass({
        db: database.app,
        catalogue,
        resolver,
        identity,
        sessionKey,
        actor: { type: 'system', id: uuidv7(), label: 'system: session end' },
        tenants: () => Promise.resolve([tenantA, tenantB]),
        report: (message) => {
          reports.push(message);
        },
        now: () => clock.at,
      });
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
    onEndSignIns = null;
    keptRefreshTokens = [];
    endSessionUrlFails = false;
    refreshAnswer = null;
    refreshedAccessToken = null;
    accessCheckHangs = false;
    unreadablePolicies = [];
    reports = [];
    livingTokens.clear();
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

  /**
   * A request whose refresh IAM has done but whose answer is still on its way, so the request holds
   * the session row. `answer` lets it arrive.
   */
  async function refreshInFlight(cookie: string) {
    let answer = (): void => undefined;
    const release = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let onRotated = (): void => undefined;
    const rotated = new Promise<void>((resolve) => {
      onRotated = resolve;
    });
    refreshAnswer = { onRotated, release };
    const request = authenticate(cookie);
    // A request that fails before IAM rotates must fail the test, not leave it waiting.
    await Promise.race([rotated, request]);
    return { request, answer };
  }

  /** Long enough for the other request to reach the locked row; the lock itself may wait 3 seconds. */
  const reachTheLock = () => new Promise((resolve) => setTimeout(resolve, 500));

  /** The token IAM gave with the nth sign-in or refresh of the test, counted from 0. */
  const tokenOf = (user: Seeded, nth: number): string =>
    `refresh|${user.tenantId}|${user.id}|${user.code}|${nth}`;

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

  describe('the refresh token of a session that ends', () => {
    function signOut(cookie: string) {
      return sessions.signOut(readCookie(cookie, SESSION_COOKIE));
    }

    /** The next request of this person has to refresh: their access token has run out. */
    async function endAccessToken(user: Seeded): Promise<void> {
      await withScopedTransaction(
        database.app,
        { tenantId: user.tenantId, userId: user.id, assignment: { level: 'corporate' } },
        resolver,
        async (tx) => {
          await tx
            .update(browserSession)
            .set({ accessExpiresAt: new Date(0) })
            .where(eq(browserSession.userId, user.id));
        },
      );
    }

    it('#971 TC1 is refused after a sign-out whose redirect nobody followed', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      const out = await signOut(cookie);
      expect(out.url).toContain('id_token_hint=');
      await expect(refreshAtIam(tokenOf(user, 0))).rejects.toMatchObject({ code: 'AUTH-007' });
      expect(endedSignIns).toEqual([
        { organizationId: tenantA, userId: user.id, refreshTokens: [tokenOf(user, 0)] },
      ]);
      expect(reports).toEqual([]);
    });

    it('#971 TC2 is refused after an idle end, and ended once when several requests notice it', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      clock.at = at(6 * MINUTE);
      const results = await Promise.allSettled(
        Array.from({ length: 4 }, () => authenticate(cookie)),
      );
      expect(results.every((result) => result.status === 'rejected')).toBe(true);
      await expect(refreshAtIam(tokenOf(user, 0))).rejects.toMatchObject({ code: 'AUTH-007' });
      expect(endedSignIns).toHaveLength(1);
    });

    it('#971 TC2 is refused after the longest time, for a locked session too', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user, { keep: true });
      clock.at = at(6 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-011' });
      // A locked session has not ended, so its token stays.
      expect([...livingTokens]).toEqual([tokenOf(user, 0)]);
      clock.at = at(12 * HOUR);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      await expect(refreshAtIam(tokenOf(user, 0))).rejects.toMatchObject({ code: 'AUTH-007' });
    });

    it('#971 TC3 does not outlive a sign-out made while it was being refreshed', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      await endAccessToken(user);
      const { request, answer } = await refreshInFlight(cookie);
      const out = signOut(cookie);
      await reachTheLock();
      answer();
      await request;
      expect((await out).url).toContain('id_token_hint=');
      expect(endedSignIns.map((ended) => ended.refreshTokens)).toEqual([[tokenOf(user, 1)]]);
      expect([...livingTokens]).toEqual([]);
      expect(await rows(tenantA, user.id)).toHaveLength(0);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
    });

    it('#971 TC3 does not outlive an idle end noticed while it was being refreshed', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      await endAccessToken(user);
      const { request, answer } = await refreshInFlight(cookie);
      clock.at = at(6 * MINUTE);
      const noticed = expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      await reachTheLock();
      answer();
      await request;
      await noticed;
      expect([...livingTokens]).toEqual([]);
    });

    it('#971 TC4 leaves another sign-in of the same person working', async () => {
      policy = { singleSessionPerChannel: false };
      const user = makeUser(tenantA, 'E-1');
      const first = await signIn(user);
      const second = await signIn(user);
      await signOut(first);
      expect([...livingTokens]).toEqual([tokenOf(user, 1)]);
      // The other sign-in can still refresh, not only use the access token it has.
      await endAccessToken(user);
      expect(await authenticate(second)).toMatchObject({ userId: user.id });
      expect([...livingTokens]).toEqual([tokenOf(user, 2)]);
    });

    it('#971 TC4 does not block the sign-out when the sign-in server fails, and says so', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      endSignInsFails = true;
      endSessionUrlFails = true;
      const out = await signOut(cookie);
      expect(out.url).toBe(`${webOrigin}/?error=AUTH-009`);
      expect(out.cookies).toHaveLength(1);
      // The ended session keeps its token for the session pass.
      expect(await rows(tenantA, user.id)).toMatchObject([{ endedReason: 'signed-out' }]);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      expect(await events(tenantA, 'logout')).toHaveLength(1);
      expect(reports).toEqual([
        `The refresh tokens of 1 session(s) of user ${user.id} (signed-out) could not be ended at IAM: IAM is down`,
        `The IAM session of user ${user.id} could not be ended at sign-out: The identity provider is down.`,
      ]);
    });

    it('#971 TC4 records an idle end when the sign-in server fails, and says so', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      endSignInsFails = true;
      clock.at = at(6 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      expect(await events(tenantA, 'session-termination')).toHaveLength(1);
      expect(reports).toHaveLength(1);
    });

    it('records one sign-out when two run together', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      await Promise.all([signOut(cookie), signOut(cookie)]);
      expect(await events(tenantA, 'logout')).toHaveLength(1);
      expect(endedSignIns).toHaveLength(1);
    });
  });

  describe('#973 the refresh tokens the other ends leave', () => {
    function changeSessions(
      user: Seeded,
      values: Partial<typeof browserSession.$inferInsert>,
    ): Promise<unknown> {
      return withScopedTransaction(
        database.app,
        { tenantId: user.tenantId, userId: user.id, assignment: { level: 'corporate' } },
        resolver,
        (tx) => tx.update(browserSession).set(values).where(eq(browserSession.userId, user.id)),
      );
    }

    /** A signed-in person whose next request has to refresh. */
    async function signedInWithEndedAccess() {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      await changeSessions(user, { accessExpiresAt: new Date(0) });
      return { user, cookie };
    }

    it('#973 TC1 a sign-in ends the newest token of a session that was being refreshed', async () => {
      const { user, cookie } = await signedInWithEndedAccess();
      const { request, answer } = await refreshInFlight(cookie);
      refreshAnswer = null;

      const newSignIn = signIn(user);
      await reachTheLock();
      answer();
      await request;
      await newSignIn;

      expect([...livingTokens]).toEqual([tokenOf(user, 2)]);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-012' });
    });

    it('#973 TC1 a sign-in succeeds while the refresh of the earlier session fails', async () => {
      const { user, cookie } = await signedInWithEndedAccess();
      refreshedAccessToken = 'not-a-token';
      const { request, answer } = await refreshInFlight(cookie);
      const refused = expect(request).rejects.toMatchObject({ code: 'AUTH-002' });

      const newSignIn = signIn(user);
      await reachTheLock();
      answer();
      await refused;
      await newSignIn;

      expect([...livingTokens]).toEqual([tokenOf(user, 2)]);
      expect(await rows(tenantA, user.id)).toMatchObject([{ endedAt: null }]);
    });

    it('#973 TC2 a refresh that IAM did not answer ends the session and its token', async () => {
      const { user, cookie } = await signedInWithEndedAccess();
      const [token = ''] = [...livingTokens];
      livingTokens.clear();

      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });

      expect(endedSignIns.map((ended) => ended.refreshTokens)).toEqual([[token]]);
      expect(await rows(tenantA, user.id)).toEqual([]);
    });

    it.each([
      ['cannot be verified', () => Promise.resolve('not-a-token'), 'AUTH-002'],
      [
        'is of another organisation',
        () => issuer.issueAccessToken({ id: uuidv7(), tenantId: uuidv7(), loginId: 'E-2' }),
        'AUTH-004',
      ],
    ])(
      '#973 TC2 a refresh whose access token %s ends the old and the new token',
      async (_, otherAccessToken, code) => {
        const { user, cookie } = await signedInWithEndedAccess();
        refreshedAccessToken = await otherAccessToken();

        await expect(authenticate(cookie)).rejects.toMatchObject({ code });

        expect(endedSignIns.map((ended) => ended.refreshTokens)).toEqual([
          [tokenOf(user, 0), tokenOf(user, 1)],
        ]);
        expect([...livingTokens]).toEqual([]);
        expect(await rows(tenantA, user.id)).toEqual([]);
      },
    );

    it('#973 TC2 a refresh that answers too late ends the session, its token and the late one', async () => {
      const { user, cookie } = await signedInWithEndedAccess();

      const { request, answer } = await refreshInFlight(cookie);
      await expect(request).rejects.toMatchObject({ code: 'AUTH-007' });

      expect(endedSignIns.map((ended) => ended.refreshTokens)).toEqual([[tokenOf(user, 0)]]);
      expect(await rows(tenantA, user.id)).toEqual([]);
      expect([...livingTokens]).toEqual([tokenOf(user, 1)]);

      answer();
      await vi.waitFor(() => {
        expect([...livingTokens]).toEqual([]);
      });
    });

    it('#973 TC2 a refresh whose new access token is never checked ends both tokens', async () => {
      const { user, cookie } = await signedInWithEndedAccess();
      accessCheckHangs = true;

      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });

      expect(endedSignIns.map((ended) => ended.refreshTokens)).toEqual([
        [tokenOf(user, 0), tokenOf(user, 1)],
      ]);
      expect(await rows(tenantA, user.id)).toEqual([]);
    });

    it('#973 TC2 the pass ends the new token of a failed refresh that IAM could not end', async () => {
      const { user, cookie } = await signedInWithEndedAccess();
      refreshedAccessToken = 'not-a-token';
      endSignInsFails = true;
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-002' });
      expect([...livingTokens]).toEqual([tokenOf(user, 1)]);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });

      endSignInsFails = false;
      await runEndPass();

      expect([...livingTokens]).toEqual([]);
      expect(await rows(tenantA, user.id)).toEqual([]);
    });

    it('#973 TC3 the pass ends a session nobody used again after its longest time, once', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user, { keep: true });
      clock.at = at(12 * HOUR - 1);
      await runEndPass();
      expect([...livingTokens]).toEqual([tokenOf(user, 0)]);

      clock.at = at(12 * HOUR);
      await Promise.all([runEndPass(), runEndPass()]);

      expect([...livingTokens]).toEqual([]);
      expect(await events(tenantA, 'session-termination')).toMatchObject([{ employeeCode: 'E-1' }]);
      const [session] = await rows(tenantA, user.id);
      const history = await withScopedTransaction(
        database.app,
        { tenantId: tenantA, userId: user.id, assignment: { level: 'corporate' } },
        resolver,
        (tx) =>
          listRecordHistory(
            tx,
            {
              module: 'access',
              entity: 'session_termination',
              entityId: session?.id ?? '',
              limit: 1,
            },
            [],
          ),
      );
      expect(history.items).toMatchObject([
        { actorType: 'system', actorLabel: 'system: session end' },
      ]);
      expect(await rows(tenantA, user.id)).toMatchObject([
        { endedReason: 'absolute', refreshTokenSeal: '', idTokenSeal: '' },
      ]);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
      expect(reports).toEqual([]);
    });

    it('#973 TC4 the pass ends the token of a sign-out that IAM could not end, and the row goes', async () => {
      const user = makeUser(tenantA, 'E-1');
      const cookie = await signIn(user);
      endSignInsFails = true;
      await sessions.signOut(readCookie(cookie, SESSION_COOKIE));
      // Signing out again must not lose the token.
      await sessions.signOut(readCookie(cookie, SESSION_COOKIE));
      expect([...livingTokens]).toEqual([tokenOf(user, 0)]);

      endSignInsFails = false;
      await runEndPass();

      expect([...livingTokens]).toEqual([]);
      expect(await rows(tenantA, user.id)).toEqual([]);
      expect(await events(tenantA, 'logout')).toHaveLength(1);
    });

    it('#973 TC4 the pass gives up for now when IAM stays down, and loses no token', async () => {
      policy = { singleSessionPerChannel: false };
      const user = makeUser(tenantA, 'E-1');
      endSignInsFails = true;
      for (let count = 0; count < 5; count += 1) {
        const cookie = await signIn(user);
        await sessions.signOut(readCookie(cookie, SESSION_COOKIE));
      }
      reports = [];

      await runEndPass();

      expect(reports).toHaveLength(3);
      expect(await rows(tenantA, user.id)).toHaveLength(5);
      endSignInsFails = false;
      await runEndPass();
      expect([...livingTokens]).toEqual([]);
    });

    it('#973 TC3 a session whose end cannot be stored does not hold up the next one', async () => {
      const first = makeUser(tenantA, 'E-1');
      await signIn(first);
      const second = makeUser(tenantA, 'E-2');
      await signIn(second);
      clock.at = at(12 * HOUR);

      await withScopedTransaction(
        database.app,
        { tenantId: tenantA, userId: first.id, assignment: { level: 'corporate' } },
        resolver,
        async (tx) => {
          // The pass cannot lock this row, and gives up on it after the database's 3 seconds.
          await tx
            .select({ id: browserSession.id })
            .from(browserSession)
            .where(eq(browserSession.userId, first.id))
            .for('update');
          await runEndPass();
        },
      );

      expect(reports).toEqual([expect.stringContaining('could not be stored')]);
      const open = (await rows(tenantA, first.id)).filter((session) => session.endedAt === null);
      expect(open.map((session) => session.userId)).toEqual([first.id]);
      expect([...livingTokens]).toEqual([tokenOf(first, 0)]);
    });

    it('#973 TC4 a session that has ended does not ask IAM to keep its token', async () => {
      const user = makeUser(tenantA, 'E-1');
      const principal = await authenticate(await signIn(user));
      endSignInsFails = true;
      await signIn(user);

      await sessions.endOtherSessions(principal);

      expect(keptRefreshTokens).toEqual([null]);
    });

    it('#973 TC4 the pass reaches every session, and stops after the one it is on', async () => {
      policy = { singleSessionPerChannel: false };
      const user = makeUser(tenantA, 'E-1');
      await signIn(user);
      const [signedIn] = await rows(tenantA, user.id);
      if (!signedIn) throw new Error('The sign-in stored no session');
      const pageAndOneMore = 101;
      const others = Array.from({ length: pageAndOneMore }, () => ({ ...signedIn, id: uuidv7() }));
      await withScopedTransaction(
        database.app,
        { tenantId: tenantA, userId: user.id, assignment: { level: 'corporate' } },
        resolver,
        (tx) => tx.insert(browserSession).values(others),
      );
      await changeSessions(user, { endedAt: clock.at, endedReason: 'replaced' });
      const holding = async () =>
        (await rows(tenantA, user.id)).filter((session) => session.refreshTokenSeal !== '').length;

      const pass = endPass();
      onEndSignIns = () => {
        pass.stop();
      };
      await pass.runOnce();
      expect(await holding()).toBe(pageAndOneMore);

      onEndSignIns = null;
      await runEndPass();
      expect(await holding()).toBe(0);
    });

    it('#973 TC4 a token that cannot be read is reported once and does not come back', async () => {
      const user = makeUser(tenantA, 'E-1');
      await signIn(user);
      await changeSessions(user, {
        endedAt: clock.at,
        endedReason: 'replaced',
        refreshTokenSeal: 'sealed with an earlier key',
      });

      await runEndPass();
      await runEndPass();

      expect(reports).toEqual([expect.stringContaining('cannot be read')]);
    });

    it('#973 TC4 the pass removes an ended session once its cookie has run out', async () => {
      const user = makeUser(tenantA, 'E-1');
      await signIn(user);
      await signIn(user);
      expect(await rows(tenantA, user.id)).toHaveLength(2);

      clock.at = at(30 * 24 * HOUR);
      await runEndPass();
      expect(await rows(tenantA, user.id)).toHaveLength(2);
      clock.at = at(30 * 24 * HOUR + 1);
      await runEndPass();

      // The second sign-in ended only now, at its longest time, so its row stays.
      expect(await rows(tenantA, user.id)).toMatchObject([{ endedReason: 'absolute' }]);
    });

    it('#973 TC5 a tenant whose policy cannot be read does not hold up the others', async () => {
      const mine = makeUser(tenantA, 'E-1');
      const theirs = makeUser(tenantB, 'E-1');
      await signIn(mine);
      await signIn(theirs);
      clock.at = at(12 * HOUR);
      unreadablePolicies = [tenantA];

      await runEndPass();

      expect([...livingTokens]).toEqual([tokenOf(mine, 0)]);
      expect(reports).toEqual([`The session pass failed for tenant ${tenantA}: IAM is down`]);
      expect(await rows(tenantA, mine.id)).toMatchObject([{ endedAt: null }]);
      expect(endedSignIns).toEqual([
        { organizationId: tenantB, userId: theirs.id, refreshTokens: [tokenOf(theirs, 1)] },
      ]);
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
