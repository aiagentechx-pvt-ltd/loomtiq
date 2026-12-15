import { eq } from 'drizzle-orm';
import { date, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { createLocalJWKSet } from 'jose';
import {
  authorizeUrl,
  createAccessTokenVerifier,
  endSessionUrl,
  PermissionCatalogue,
  permissionKey,
  type OidcEndpoints,
  type TokenSet,
} from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { applyEntitlement } from '@loomtiq/entitlements';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import { reactivateUser } from '../../application/admin';
import type { IdentityDirectory, UnlockCheckRequest } from '../../application/identity';
import { SESSION_COOKIE, AccessService, readCookie } from '../../application/session';
import type { SupplierDirectory, SupplierParty } from '../../application/suppliers';
import { permissions as accessPermissions } from '../../domain/permissions';
import { appUser, role, rolePermission, scopeAssignment } from '../../infra/schema';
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
  createdBy: uuid('created_by').notNull(),
  updatedBy: uuid('updated_by').notNull(),
});

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const database = useTestDatabase();
const MINUTE = 60_000;
const START = Date.parse('2026-11-23T08:00:00.000Z');
const portalKeys = ['purchasing.supplier-portal.view', 'purchasing.supplier-portal.save'];

const resolver: ScopeResolver = {
  resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }),
};

const catalogue = new PermissionCatalogue();
catalogue.register([
  ...accessPermissions,
  { module: 'purchasing', menu: 'supplier-portal', action: 'view', label: 'View' },
  { module: 'purchasing', menu: 'supplier-portal', action: 'save', label: 'Save' },
  { module: 'purchasing', menu: 'expected-receipt', action: 'save', label: 'Save' },
]);

describe('supplier users sign in and get the portal menu (SUP-A02)', () => {
  let issuer: TestIssuer;
  let tenantId: string;
  const clock = { at: new Date(START) };
  const known = new Map<string, SupplierParty>();
  let unlockChecks: UnlockCheckRequest[] = [];
  let enabledLogins: string[] = [];
  let identityPort: IdentityDirectory;
  let current = { id: '', loginId: '' };
  let wired = true;
  let service: (suppliers: boolean) => AccessService;

  const directory: SupplierDirectory = {
    supplierOf: (_tx, partyId) => Promise.resolve(known.get(partyId) ?? null),
    supplierByCode: (_tx, code) =>
      Promise.resolve(
        [...known.values()].find((party) => party.code.toLowerCase() === code.toLowerCase()) ??
          null,
      ),
  };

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
    const tokensFor = async (nonce: string): Promise<TokenSet> => ({
      accessToken: await issuer.issueAccessToken({
        id: current.id,
        tenantId,
        loginId: current.loginId,
      }),
      refreshToken: 'refresh-token',
      // An idle session locks only when the user kept itself signed in; otherwise it expires.
      idToken: await issuer.issueIdToken({
        subject: current.id,
        nonce,
        audience: clientId,
        keepSignedIn: true,
      }),
      expiresIn: 600,
    });
    const oidc = {
      authorizationUrl: (input: { state: string; nonce: string; codeChallenge: string }) =>
        Promise.resolve(
          authorizeUrl(endpoints, {
            clientId,
            redirectUri,
            audience: issuer.audience,
            state: input.state,
            nonce: input.nonce,
            codeChallenge: input.codeChallenge,
          }),
        ),
      exchangeCode: (input: { code: string }) => tokensFor(input.code),
      refresh: () => tokensFor(''),
      endSessionUrl: (idToken: string) =>
        Promise.resolve(
          endSessionUrl(endpoints, { clientId, postLogoutRedirectUri: `${webOrigin}/`, idToken }),
        ),
    };
    identityPort = {
      readPolicy: () =>
        Promise.resolve({
          id: uuidv7(),
          version: 1,
          updatedAt: new Date(),
          updatedBy: 'test',
          overrides: {},
          values: Object.fromEntries(
            Object.entries({
              idleMinutes: 5,
              absoluteHours: 12,
              warnSeconds: 60,
              singleSessionPerChannel: true,
              keepSignedInAllowed: true,
            }).map(([key, value]) => [key, { value, source: 'customer' }]),
          ),
        }),
      checkUnlockPassword: (input: UnlockCheckRequest) => {
        unlockChecks.push(input);
        return Promise.resolve('ok' as const);
      },
      enableLogin: (userId: string) => {
        enabledLogins.push(userId);
        return Promise.resolve();
      },
    } as unknown as IdentityDirectory;
    service = (withPort) =>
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
        identity: identityPort,
        now: () => clock.at,
        ...(withPort ? { suppliers: directory } : {}),
        supplierPortal: { routeKeys: portalKeys, roleKeys: portalKeys },
      });
  });

  beforeEach(async () => {
    await database.reset();
    tenantId = uuidv7();
    clock.at = new Date(START);
    known.clear();
    unlockChecks = [];
    enabledLogins = [];
    wired = true;
  });

  const sessions = (): AccessService => service(wired);

  function scoped<T>(userId: string, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
    return withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      run,
    );
  }

  /** An active supplier SUP-0001 and its user, holding a role with a portal key and a staff key. */
  async function supplierUser(partyId = uuidv7()) {
    const userId = uuidv7();
    const roleId = uuidv7();
    known.set(partyId, { id: partyId, code: 'SUP-0001', name: 'Supplier One', active: true });
    await scoped(userId, async (tx) => {
      await tx.insert(appUser).values({
        id: userId,
        tenantId,
        employeeCode: 'SUP-0001.asha',
        employeeCodeKey: 'sup-0001.asha',
        displayName: 'SUP-0001.asha',
        userKind: 'supplier',
        partyId,
        createdBy: userId,
        updatedBy: userId,
      });
      await tx.insert(role).values({
        id: roleId,
        tenantId,
        code: `supplier-${roleId}`,
        name: 'Supplier',
        createdBy: userId,
        updatedBy: userId,
      });
      await tx.insert(rolePermission).values(
        ['purchasing.supplier-portal.view', 'purchasing.expected-receipt.save'].map(
          (permissionKey) => ({
            tenantId,
            roleId,
            permissionKey,
            createdBy: userId,
            updatedBy: userId,
          }),
        ),
      );
      await tx.insert(scopeAssignment).values({
        tenantId,
        userId,
        roleId,
        level: 'corporate',
        createdBy: userId,
        updatedBy: userId,
      });
      // A tenant with Workforce employees: the supplier user is not one of them.
      await tx.insert(workforceEmployee).values({
        id: uuidv7(),
        tenantId,
        code: 'E-1',
        fullName: 'Name of E-1',
        designation: 'Keeper',
        dateOfJoining: '2020-01-01',
        companyId: uuidv7(),
        homeBranchId: uuidv7(),
        status: 'active',
        createdBy: userId,
        updatedBy: userId,
      });
    });
    return { userId, partyId };
  }

  const bearer = async (userId: string, loginId: string) => ({
    headers: { authorization: `Bearer ${await tokenFor(userId, loginId)}` },
  });

  function tokenFor(userId: string, loginId: string): Promise<string> {
    return issuer.issueAccessToken({ id: userId, tenantId, loginId });
  }

  it('SUP-A02 TC1 an active supplier user signs in with its supplier on the menu', async () => {
    const { userId, partyId } = await supplierUser();
    const principal = await sessions().authenticate(await bearer(userId, 'SUP-0001.asha'));
    const party = { id: partyId, code: 'SUP-0001', name: 'Supplier One' };
    expect(principal.party).toEqual(party);
    const menu = sessions().menu(principal);
    expect(menu.user.party).toEqual(party);
    expect(menu.menus.map((item) => `${item.module}.${item.menu}`)).toEqual([
      'purchasing.supplier-portal',
    ]);
  });

  it.each([
    [
      'the supplier made inactive',
      (partyId: string) => {
        known.set(partyId, { id: partyId, code: 'SUP-0001', name: 'Supplier One', active: false });
      },
    ],
    [
      'the party no longer a supplier',
      (partyId: string) => {
        known.delete(partyId);
      },
    ],
    [
      'the port not wired',
      () => {
        wired = false;
      },
    ],
  ])('SUP-A02 TC2 %s refuses the supplier user with AUTH-010', async (_case, change) => {
    const { userId, partyId } = await supplierUser();
    await sessions().authenticate(await bearer(userId, 'SUP-0001.asha'));
    change(partyId);
    await expect(
      sessions().authenticate(await bearer(userId, 'SUP-0001.asha')),
    ).rejects.toMatchObject({ code: 'AUTH-010' });
  });

  it('SUP-A02 TC2 staff are not affected when the port is not wired', async () => {
    wired = false;
    const staffId = uuidv7();
    const principal = await sessions().authenticate(await bearer(staffId, 'E-9'));
    expect(principal.party).toBeNull();
    expect(principal.userId).toBe(staffId);
  });

  it('SUP-A02 TC4 a locked supplier session unlocks without the Workforce check', async () => {
    const { userId } = await supplierUser();
    const cookie = await cookieSignIn(userId);
    clock.at = new Date(START + 6 * MINUTE);
    await expect(sessions().authenticate({ headers: { cookie } })).rejects.toMatchObject({
      code: 'AUTH-011',
    });
    const menu = await unlock(cookie);
    expect(menu.user.party).toMatchObject({ code: 'SUP-0001', name: 'Supplier One' });
    expect(unlockChecks).toHaveLength(1);
  });

  it('SUP-A02 TC4 a locked session of an inactive supplier is refused before IAM is asked', async () => {
    const { userId, partyId } = await supplierUser();
    const cookie = await cookieSignIn(userId);
    clock.at = new Date(START + 6 * MINUTE);
    await expect(sessions().authenticate({ headers: { cookie } })).rejects.toMatchObject({
      code: 'AUTH-011',
    });
    known.set(partyId, { id: partyId, code: 'SUP-0001', name: 'Supplier One', active: false });
    await expect(unlock(cookie)).rejects.toMatchObject({ code: 'AUTH-010' });
    expect(unlockChecks).toHaveLength(0);
  });

  it('SUP-A02 TC6 a first sign-in with a supplier login creates no user', async () => {
    known.set('p', { id: 'p', code: 'SUP-0001', name: 'Supplier One', active: true });
    const strangerId = uuidv7();
    await expect(
      sessions().authenticate(await bearer(strangerId, 'SUP-0001.stranger')),
    ).rejects.toMatchObject({ code: 'AUTH-010' });
    expect(await scoped(strangerId, (tx) => tx.select().from(appUser))).toEqual([]);
    // A login that does not start with a supplier code still makes its user, as before.
    const staffId = uuidv7();
    await sessions().authenticate(await bearer(staffId, 'E-9.shift'));
    expect(await scoped(staffId, (tx) => tx.select().from(appUser))).toHaveLength(1);
  });

  it('SUP-A02 TC6 a first sign-in with a lower-case supplier prefix creates no user', async () => {
    known.set('p', { id: 'p', code: 'SUP-0001', name: 'Supplier One', active: true });
    const strangerId = uuidv7();
    await expect(
      sessions().authenticate(await bearer(strangerId, 'sup-0001.stranger')),
    ).rejects.toMatchObject({ code: 'AUTH-010' });
    expect(await scoped(strangerId, (tx) => tx.select().from(appUser))).toEqual([]);
  });

  it('SUP-A02 TC6 without the port a first sign-in behaves as before', async () => {
    wired = false;
    const staffId = uuidv7();
    await sessions().authenticate(await bearer(staffId, 'SUP-0001.stranger'));
    expect(await scoped(staffId, (tx) => tx.select().from(appUser))).toHaveLength(1);
  });

  it('SUP-A02 TC7 a plan without portals refuses supplier users and not staff', async () => {
    const { userId } = await supplierUser();
    const staffId = uuidv7();
    // E-1 is the Workforce employee supplierUser seeds.
    await sessions().authenticate(await bearer(staffId, 'E-1'));
    const plan = (features: string[]) =>
      applyEntitlement(database.app, {
        tenantId,
        operator: { id: uuidv7(), label: 'A. Rao' },
        plan: {
          product: PRODUCT_KEY,
          planCode: 'starter',
          features,
          limits: {},
          validFrom: '2026-11-01',
          validTo: '2027-10-31',
          state: 'active',
        },
        today: '2026-11-23',
      });
    await plan(['core']);
    await expect(
      sessions().authenticate(await bearer(userId, 'SUP-0001.asha')),
    ).rejects.toMatchObject({ code: 'AUTH-010' });
    expect((await sessions().authenticate(await bearer(staffId, 'E-1'))).party).toBeNull();
    await plan(['core', 'portals']);
    const principal = await sessions().authenticate(await bearer(userId, 'SUP-0001.asha'));
    expect(principal.party?.code).toBe('SUP-0001');
  });

  it('SUP-A02 TC8 an administrator reactivates a supplier user in a tenant with employees', async () => {
    const { userId } = await supplierUser();
    await reactivate(userId);
    expect(enabledLogins).toEqual([userId]);
    expect(await activeOf(userId)).toBe(true);
  });

  it('SUP-A02 TC8 a staff user who is not a Workforce employee is still refused reactivation', async () => {
    const { userId } = await supplierUser();
    const staffId = uuidv7();
    await scoped(userId, (tx) =>
      tx.insert(appUser).values({
        id: staffId,
        tenantId,
        employeeCode: 'E-9',
        employeeCodeKey: 'e-9',
        displayName: 'E-9',
        createdBy: userId,
        updatedBy: userId,
      }),
    );
    await expect(reactivate(staffId)).rejects.toMatchObject({ code: 'WRITE-001' });
    expect(enabledLogins).toEqual([]);
    expect(await activeOf(staffId)).toBe(false);
  });

  /** Makes the user inactive, then reactivates it as an administrator holding every access permission. */
  async function reactivate(userId: string) {
    const actorId = uuidv7();
    await scoped(actorId, async (tx) => {
      await tx.update(appUser).set({ active: false }).where(eq(appUser.id, userId));
      await tx.insert(appUser).values({
        id: actorId,
        tenantId,
        employeeCode: 'E-1',
        employeeCodeKey: 'e-1',
        displayName: 'Administrator',
        createdBy: actorId,
        updatedBy: actorId,
      });
    });
    const rows = await scoped(actorId, (tx) =>
      tx.select({ version: appUser.version }).from(appUser).where(eq(appUser.id, userId)),
    );
    return reactivateUser(
      {
        db: database.app,
        catalogue,
        resolver,
        identity: identityPort,
        productKey: PRODUCT_KEY,
        businessToday: () => Promise.resolve('2026-11-23'),
      },
      {
        loginId: 'E-1',
        permissions: new Set(accessPermissions.map((item) => permissionKey(item))),
        auth: { tenantId, userId: actorId, assignment: { level: 'corporate' } },
        scope: { branchIds: [], companyIds: [] },
      },
      userId,
      { version: rows[0]?.version },
    );
  }

  async function activeOf(userId: string): Promise<boolean | undefined> {
    const rows = await scoped(userId, (tx) =>
      tx.select({ active: appUser.active }).from(appUser).where(eq(appUser.id, userId)),
    );
    return rows[0]?.active;
  }

  async function cookieSignIn(userId: string): Promise<string> {
    current = { id: userId, loginId: 'SUP-0001.asha' };
    const started = await sessions().beginSignIn();
    const authorize = new URL(started.url);
    const completed = await sessions().completeSignIn({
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

  function unlock(cookie: string) {
    return sessions().unlock(
      readCookie(cookie, SESSION_COOKIE),
      { password: 'the-password' },
      { ip: '203.0.113.7', userAgent: 'vitest' },
    );
  }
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
