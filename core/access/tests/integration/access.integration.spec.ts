import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { createLocalJWKSet } from 'jose';
import {
  authorizeUrl,
  createAccessTokenVerifier,
  endSessionUrl,
  PermissionCatalogue,
  type OidcEndpoints,
  type TokenSet,
} from '@loomtiq/auth';
import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import { permissions as masterDataPermissions } from '@loomtiq/master-data';
import type { IdentityDirectory } from '../../application/identity';
import { permissions as accessPermissions } from '../../domain/permissions';
import {
  AccessService,
  readCookie,
  SESSION_COOKIE,
  type AccessDeps,
  type AccessRuntime,
} from '../../application/session';
import { appUser, browserSession, role, rolePermission, scopeAssignment } from '../../infra/schema';
import { PRODUCT_KEY } from '../product-key';

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const database = useTestDatabase();

let issuer: TestIssuer | undefined;

describe('access sessions and row level security', () => {
  let sessions: AccessService;
  let boot: AccessService;
  const refreshCalls: string[] = [];
  let codeVerifier = '';
  let pending: { state: string; nonce: string; codeChallenge: string } | null = null;
  const cookieTenant = uuidv7();
  const cookieUser = uuidv7();

  const resolver: ScopeResolver = {
    async resolve(auth) {
      switch (auth.assignment.level) {
        case 'branch':
          return { branchIds: [auth.assignment.branchId], companyIds: [] };
        case 'company':
          return { branchIds: [], companyIds: [auth.assignment.companyId] };
        case 'unit':
        case 'corporate':
          return { branchIds: [], companyIds: [] };
        default: {
          const unknown: never = auth.assignment;
          throw new Error(`Unknown scope assignment ${JSON.stringify(unknown)}.`);
        }
      }
    },
  };

  beforeAll(async () => {
    issuer = await createTestIssuer();
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const catalogue = new PermissionCatalogue();
    catalogue.register([...masterDataPermissions, ...accessPermissions]);
    const runtime: AccessRuntime = {
      databaseUrl: database.appUrl,
      issuer: issuer.issuer,
      audience: issuer.audience,
      clientId,
      redirectUri: `${webOrigin}/auth/callback`,
      postLogoutRedirectUri: `${webOrigin}/`,
      webOrigin,
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
      secureCookies: false,
      bootstrapOwner: false,
    };
    const endpoints = endpointsFor(issuer.issuer);
    const oidc = {
      async authorizationUrl(input: { state: string; nonce: string; codeChallenge: string }) {
        pending = input;
        return authorizeUrl(endpoints, {
          clientId,
          redirectUri: runtime.redirectUri,
          audience: runtime.audience,
          state: input.state,
          nonce: input.nonce,
          codeChallenge: input.codeChallenge,
        });
      },
      async exchangeCode(input: { code: string; codeVerifier: string }): Promise<TokenSet> {
        codeVerifier = input.codeVerifier;
        if (!pending) {
          throw new Error('The sign-in attempt has no PKCE challenge.');
        }
        return {
          accessToken: await signAccess({ subject: cookieUser, tenantId: cookieTenant }),
          refreshToken: 'original-refresh-token-plaintext-131',
          idToken: await signId(pending.nonce, cookieUser),
          expiresIn: 600,
        };
      },
      async refresh(refreshToken: string): Promise<TokenSet> {
        refreshCalls.push(refreshToken);
        await new Promise((resolve) => setTimeout(resolve, 80));
        return {
          accessToken: await signAccess({ subject: cookieUser, tenantId: cookieTenant }),
          refreshToken: 'rotated-refresh-token-plaintext-131',
          idToken: null,
          expiresIn: 600,
        };
      },
      async endSessionUrl(idToken: string) {
        return endSessionUrl(endpoints, {
          clientId,
          postLogoutRedirectUri: runtime.postLogoutRedirectUri,
          idToken,
        });
      },
    };
    const deps: AccessDeps = {
      db: database.app,
      runtime,
      catalogue,
      resolver,
      verifier,
      oidc,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-22'),
      identity: {
        readPolicy: () =>
          Promise.resolve({
            id: uuidv7(),
            version: 1,
            updatedAt: new Date(),
            updatedBy: 'test',
            overrides: {},
            values: {},
          }),
      } as unknown as IdentityDirectory,
    };
    sessions = new AccessService(deps);
    boot = new AccessService({
      ...deps,
      runtime: { ...runtime, bootstrapOwner: true },
    });
  });

  beforeEach(async () => {
    refreshCalls.length = 0;
    await database.reset();
  });

  it('seals the refresh token, rotates it near expiry, and ends the provider session', async () => {
    const started = await sessions.beginSignIn();
    const authorize = new URL(started.url);
    expect(authorize.searchParams.get('resource')).toBe(currentIssuer().audience);
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    const completed = await sessions.completeSignIn({
      oidcCookie: readCookie(started.cookie, 'loomtiq_oidc'),
      code: 'ok',
      state: authorize.searchParams.get('state') ?? undefined,
      error: undefined,
    });
    expect(createHash('sha256').update(codeVerifier).digest('base64url')).toBe(
      authorize.searchParams.get('code_challenge'),
    );
    const sealed = await scoped(database.app, cookieTenant, cookieUser, resolver, (tx) =>
      tx.select().from(browserSession),
    );
    expect(sealed.map((row) => row.refreshTokenSeal).join('\n')).not.toContain(
      'original-refresh-token-plaintext-131',
    );
    await scoped(database.app, cookieTenant, cookieUser, resolver, async (tx) => {
      for (const row of sealed) {
        await tx
          .update(browserSession)
          .set({ accessExpiresAt: new Date(0), updatedAt: new Date(), version: row.version + 1 })
          .where(eq(browserSession.id, row.id));
      }
    });
    const cookie = completed.cookies.find((value) => value.startsWith(`${SESSION_COOKIE}=`));
    await sessions.authenticate({ headers: { cookie } });
    expect(refreshCalls).toEqual(['original-refresh-token-plaintext-131']);
    const rotated = await scoped(database.app, cookieTenant, cookieUser, resolver, (tx) =>
      tx.select().from(browserSession),
    );
    expect(rotated.map((row) => row.refreshTokenSeal).join('\n')).not.toContain(
      'rotated-refresh-token-plaintext-131',
    );
    const ended = await sessions.signOut(readCookie(cookie, SESSION_COOKIE));
    expect(ended.url).toContain('id_token_hint=');
  });

  it('rotates once when two refreshes run together', async () => {
    const started = await sessions.beginSignIn();
    const authorize = new URL(started.url);
    const completed = await sessions.completeSignIn({
      oidcCookie: readCookie(started.cookie, 'loomtiq_oidc'),
      code: 'ok',
      state: authorize.searchParams.get('state') ?? undefined,
      error: undefined,
    });
    const sealed = await scoped(database.app, cookieTenant, cookieUser, resolver, (tx) =>
      tx.select().from(browserSession),
    );
    await scoped(database.app, cookieTenant, cookieUser, resolver, async (tx) => {
      for (const row of sealed) {
        await tx
          .update(browserSession)
          .set({ accessExpiresAt: new Date(0), updatedAt: new Date(), version: row.version + 1 })
          .where(eq(browserSession.id, row.id));
      }
    });
    const cookie = completed.cookies.find((value) => value.startsWith(`${SESSION_COOKIE}=`));
    const before = refreshCalls.length;
    const [first, second] = await Promise.all([
      sessions.authenticate({ headers: { cookie } }),
      sessions.authenticate({ headers: { cookie } }),
    ]);
    expect(refreshCalls.length - before).toBe(1);
    expect(first.userId).toBe(cookieUser);
    expect(second.userId).toBe(cookieUser);
    expect(first.tenantId).toBe(cookieTenant);
    expect(second.tenantId).toBe(cookieTenant);
  });

  it('hides rows without a tenant and across tenants', async () => {
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    const userA = uuidv7();
    await scoped(database.app, tenantA, userA, resolver, (tx) =>
      tx.insert(appUser).values({
        id: userA,
        tenantId: tenantA,
        employeeCode: `E-${userA}`,
        employeeCodeKey: `e-${userA}`,
        displayName: `E-${userA}`,
        createdBy: userA,
        updatedBy: userA,
      }),
    );
    expect(await database.app.select().from(appUser)).toEqual([]);
    const hidden = await scoped(database.app, tenantB, uuidv7(), resolver, (tx) =>
      tx.select().from(appUser),
    );
    expect(hidden).toEqual([]);
    await expect(
      database.app.insert(appUser).values({
        id: uuidv7(),
        tenantId: tenantA,
        employeeCode: 'OUTSIDE-1',
        employeeCodeKey: 'outside-1',
        displayName: 'Outside',
        createdBy: userA,
        updatedBy: userA,
      }),
    ).rejects.toThrow();
  });

  it('uses the most specific branch role and ignores request scope', async () => {
    const tenantId = uuidv7();
    const userId = uuidv7();
    const first = uuidv7();
    const second = uuidv7();
    const [branchA, branchB] = [first, second].sort();
    const token = await signAccess({ subject: userId, tenantId });
    const created = await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } });
    expect(created.tenantId).toBe(tenantId);

    await scoped(database.app, tenantId, userId, resolver, async (tx) => {
      const viewers = uuidv7();
      const editors = uuidv7();
      await tx.insert(role).values([
        {
          id: viewers,
          tenantId,
          code: `view-${viewers}`,
          name: 'View',
          createdBy: userId,
          updatedBy: userId,
        },
        {
          id: editors,
          tenantId,
          code: `edit-${editors}`,
          name: 'Edit',
          createdBy: userId,
          updatedBy: userId,
        },
      ]);
      await tx.insert(rolePermission).values([
        {
          tenantId,
          roleId: viewers,
          permissionKey: 'access.users.view',
          createdBy: userId,
          updatedBy: userId,
        },
        {
          tenantId,
          roleId: editors,
          permissionKey: 'access.roles.view',
          createdBy: userId,
          updatedBy: userId,
        },
      ]);
      await tx.insert(scopeAssignment).values([
        {
          tenantId,
          userId,
          roleId: viewers,
          level: 'branch',
          branchId: branchA,
          createdBy: userId,
          updatedBy: userId,
        },
        {
          tenantId,
          userId,
          roleId: editors,
          level: 'branch',
          branchId: branchB,
          createdBy: userId,
          updatedBy: userId,
        },
      ]);
    });

    const menu = sessions.menu(
      await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } }),
    );
    expect(menu.user.displayName).toBe(`E-${userId}`);
    expect(menu.activeBranchId).toBe(branchA);
    expect(menu.menus).toEqual([
      { module: 'access', menu: 'users', group: 'setup', actions: ['view'] },
    ]);
    const switched = await sessions.switchBranch(
      await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } }),
      branchB,
      { tenantId: uuidv7(), branchIds: [uuidv7()], companyId: uuidv7() },
    );
    expect(switched.user.tenantId).toBe(tenantId);
    expect(switched.activeBranchId).toBe(branchB);
    expect(switched.menus.map((item) => item.menu)).toEqual(['roles']);
    const switchHistory = await withAuditedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: userId, label: `${userId}@example.com` },
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'access', entity: 'app_user', entityId: userId, limit: 20 },
          [],
        ),
    );
    expect(
      switchHistory.items.some(
        (item) => item.fieldName === 'write_outcome' && item.after === 'updated',
      ),
    ).toBe(true);
    await expect(
      sessions.switchBranch(
        await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } }),
        uuidv7(),
      ),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
  });

  it('signs in a regional user whose unit has no branch today, with a menu and no branches', async () => {
    const tenantId = uuidv7();
    const userId = uuidv7();
    const unitId = uuidv7();
    const token = await signAccess({ subject: userId, tenantId });
    await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } });
    await scoped(database.app, tenantId, userId, resolver, async (tx) => {
      const regional = uuidv7();
      await tx.insert(role).values({
        id: regional,
        tenantId,
        code: `ro-${regional}`,
        name: 'Regional',
        createdBy: userId,
        updatedBy: userId,
      });
      await tx.insert(rolePermission).values({
        tenantId,
        roleId: regional,
        permissionKey: 'master-data.branch.view',
        createdBy: userId,
        updatedBy: userId,
      });
      await tx.insert(scopeAssignment).values({
        tenantId,
        userId,
        roleId: regional,
        level: 'unit',
        unitId,
        createdBy: userId,
        updatedBy: userId,
      });
    });

    // The resolver gives the unit nothing, as for a new region: no AUTH-006, an empty scope.
    const principal = await sessions.authenticate({
      headers: { authorization: `Bearer ${token}` },
    });
    expect(principal.scope).toEqual({ branchIds: [], companyIds: [] });
    const menu = sessions.menu(principal);
    expect(menu.assignment).toEqual({ level: 'unit', unitId });
    expect(menu.branches).toEqual([]);
    expect(menu.activeBranchId).toBeNull();
    expect(menu.menus.map((item) => `${item.module}.${item.menu}`)).toEqual(['master-data.branch']);
  });

  it('audits the development owner role and grant', async () => {
    const tenantId = uuidv7();
    const userId = uuidv7();
    const token = await signAccess({ subject: userId, tenantId });
    const principal = await boot.authenticate({ headers: { authorization: `Bearer ${token}` } });
    expect(principal.permissions.has('access.roles.view')).toBe(true);
    const roles = await scoped(database.app, tenantId, userId, resolver, (tx) =>
      tx.select().from(role),
    );
    expect(roles.map((row) => row.code)).toEqual(['owner']);
    const roleId = roles[0]?.id;
    if (!roleId) {
      throw new Error('The owner role was not inserted.');
    }
    const history = await withAuditedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: userId, label: `${userId}@example.com` },
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'access', entity: 'role', entityId: roleId, limit: 20 },
          [],
        ),
    );
    expect(
      history.items.some((item) => item.fieldName === 'write_outcome' && item.after === 'created'),
    ).toBe(true);
    const grants = await scoped(database.app, tenantId, userId, resolver, (tx) =>
      tx.select().from(rolePermission),
    );
    expect(grants.length).toBeGreaterThan(0);
    const grantId = grants[0]?.id;
    if (!grantId) {
      throw new Error('The owner grant was not inserted.');
    }
    const grantHistory = await withAuditedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: userId, label: `${userId}@example.com` },
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'access', entity: 'role_permission', entityId: grantId, limit: 10 },
          [],
        ),
    );
    expect(
      grantHistory.items.some(
        (item) => item.fieldName === 'write_outcome' && item.after === 'created',
      ),
    ).toBe(true);
  });

  it('adds permissions the development owner role lacks at the next sign-in', async () => {
    const tenantId = uuidv7();
    const userId = uuidv7();
    const token = await signAccess({ subject: userId, tenantId });
    const request = { headers: { authorization: `Bearer ${token}` } };
    await boot.authenticate(request);
    const held = () =>
      scoped(database.app, tenantId, userId, resolver, (tx) => tx.select().from(rolePermission));
    const full = (await held()).length;
    const stale = (await held()).slice(0, 3);
    await scoped(database.app, tenantId, userId, resolver, async (tx) => {
      for (const row of stale) {
        await tx.delete(rolePermission).where(eq(rolePermission.id, row.id));
      }
    });
    const before = await scoped(database.app, tenantId, userId, resolver, (tx) =>
      tx.select().from(role),
    );
    expect(await held()).toHaveLength(full - 3);

    await sessions.authenticate(request);
    expect(await held()).toHaveLength(full - 3);

    const principal = await boot.authenticate(request);
    expect(await held()).toHaveLength(full);
    for (const row of stale) {
      expect(principal.permissions.has(row.permissionKey)).toBe(true);
    }
    const after = await scoped(database.app, tenantId, userId, resolver, (tx) =>
      tx.select().from(role),
    );
    expect(after[0]?.version).toBe((before[0]?.version ?? 0) + 1);

    await boot.authenticate(request);
    const unchanged = await scoped(database.app, tenantId, userId, resolver, (tx) =>
      tx.select().from(role),
    );
    expect(unchanged[0]?.version).toBe(after[0]?.version);
  });

  it('rejects the same subject from another organisation', async () => {
    const userId = uuidv7();
    const home = await signAccess({ subject: userId, tenantId: uuidv7() });
    await sessions.authenticate({ headers: { authorization: `Bearer ${home}` } });
    const foreign = await signAccess({ subject: userId, tenantId: uuidv7() });
    await expect(
      sessions.authenticate({ headers: { authorization: `Bearer ${foreign}` } }),
    ).rejects.toMatchObject({ code: 'AUTH-004' });
  });
});

function currentIssuer(): TestIssuer {
  if (!issuer) {
    throw new Error('The test issuer is not ready.');
  }
  return issuer;
}

function endpointsFor(iss: string): OidcEndpoints {
  return {
    issuer: iss,
    authorizationEndpoint: `${iss}/authorize`,
    tokenEndpoint: `${iss}/token`,
    endSessionEndpoint: `${iss}/end`,
    jwksUri: `${iss}/jwks`,
  };
}

function scoped<T>(
  db: AppDatabase,
  tenantId: string,
  userId: string,
  resolver: ScopeResolver,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return withScopedTransaction(
    db,
    { tenantId, userId, assignment: { level: 'corporate' } },
    resolver,
    run,
  );
}

function signAccess(input: { subject: string; tenantId: string }): Promise<string> {
  return currentIssuer().issueAccessToken({
    id: input.subject,
    tenantId: input.tenantId,
    loginId: `E-${input.subject}`,
  });
}

function signId(nonce: string, subject: string): Promise<string> {
  return currentIssuer().issueIdToken({ subject, nonce, audience: clientId });
}
