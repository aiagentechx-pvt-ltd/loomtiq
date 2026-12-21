import { createLocalJWKSet } from 'jose';
import {
  authorizeUrl,
  createAccessTokenVerifier,
  endSessionUrl,
  PermissionCatalogue,
  permissionKey,
  type OidcEndpoints,
  type PermissionDefinition,
  type TokenSet,
} from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { applyEntitlement } from '@loomtiq/entitlements';
import {
  countingResolver,
  createTestIssuer,
  useTestDatabase,
  type CountingResolver,
  type TestIssuer,
} from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import type { IdentityDirectory } from '../../application/identity';
import { allowedFeatures, catalogueModules } from '../../application/module-plan';
import { SESSION_COOKIE, AccessService, readCookie } from '../../application/session';
import { permissions as accessPermissions, usersView } from '../../domain/permissions';
import { role, rolePermission, scopeAssignment } from '../../infra/schema';
import { PRODUCT_KEY } from '../product-key';

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const database = useTestDatabase();
const MINUTE = 60_000;
/**
 * Before PERF-T05 a cookie request opened nine: session, user, user and employee, assignments,
 * user count, scope, role, role keys, features. It now opens five.
 */
const TRANSACTIONS_PER_COOKIE_REQUEST = 5;

const coreKey = {
  module: 'master-data',
  menu: 'items',
  action: 'view',
  label: 'View items',
} as const satisfies PermissionDefinition;
const operationsKey = {
  module: 'inventory',
  menu: 'stock',
  action: 'view',
  label: 'View stock',
} as const satisfies PermissionDefinition;
const grantedKeys = [usersView, coreKey, operationsKey].map((item) => permissionKey(item));

const branchOne = uuidv7();
const branchTwo = uuidv7();
const corporateBranches = [branchOne, branchTwo].sort();

const baseResolver: ScopeResolver = {
  async resolve(auth) {
    if (auth.assignment.level === 'branch') {
      return { branchIds: [auth.assignment.branchId], companyIds: [] };
    }
    return auth.assignment.level === 'corporate'
      ? { branchIds: corporateBranches, companyIds: [] }
      : { branchIds: [], companyIds: [] };
  },
};

/** The customer-level session policy: five idle minutes, twelve absolute hours. */
function policyLevel() {
  const values = {
    idleMinutes: 5,
    absoluteHours: 12,
    warnSeconds: 60,
    singleSessionPerChannel: true,
    keepSignedInAllowed: true,
  };
  return {
    id: uuidv7(),
    version: 1,
    updatedAt: new Date(),
    updatedBy: 'test',
    overrides: {},
    values: Object.fromEntries(
      Object.entries(values).map(([name, value]) => [name, { value, source: 'customer' }]),
    ),
  };
}

interface Person {
  id: string;
  tenantId: string;
  code: string;
}

describe('PERF-T05 the cookie request path', () => {
  let issuer: TestIssuer;
  let counter: CountingResolver;
  let sessions: AccessService;
  let current: Person;
  let keepClaim: true | undefined;
  const clock = { at: new Date('2026-11-23T08:00:00.000Z') };

  const catalogue = new PermissionCatalogue();
  catalogue.register([...accessPermissions, coreKey, operationsKey]);

  function build(bootstrapOwner: boolean): AccessService {
    const iss = issuer.issuer;
    const redirectUri = `${webOrigin}/auth/callback`;
    const endpoints: OidcEndpoints = {
      issuer: iss,
      authorizationEndpoint: `${iss}/authorize`,
      tokenEndpoint: `${iss}/token`,
      endSessionEndpoint: `${iss}/end`,
      jwksUri: `${iss}/jwks`,
    };
    const verifier = createAccessTokenVerifier({
      issuer: iss,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const identity = {
      readPolicy: () => Promise.resolve(policyLevel()),
    } as unknown as IdentityDirectory;
    return new AccessService({
      db: database.app,
      runtime: {
        databaseUrl: database.appUrl,
        issuer: iss,
        audience: issuer.audience,
        clientId,
        redirectUri,
        postLogoutRedirectUri: `${webOrigin}/`,
        webOrigin,
        sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
        secureCookies: false,
        bootstrapOwner,
      },
      catalogue,
      resolver: counter.resolver,
      verifier,
      oidc: {
        authorizationUrl: (input) =>
          Promise.resolve(
            authorizeUrl(endpoints, {
              clientId,
              redirectUri,
              audience: issuer.audience,
              ...input,
            }),
          ),
        exchangeCode: async (input: { code: string }): Promise<TokenSet> => ({
          accessToken: await issuer.issueAccessToken({
            id: current.id,
            tenantId: current.tenantId,
            loginId: current.code,
          }),
          refreshToken: `refresh|${current.id}`,
          idToken: await issuer.issueIdToken({
            subject: current.id,
            nonce: input.code,
            audience: clientId,
            keepSignedIn: keepClaim,
          }),
          expiresIn: 600,
        }),
        refresh: () => Promise.reject(new Error('A cookie request here needs no token refresh.')),
        endSessionUrl: (idToken: string) =>
          Promise.resolve(
            endSessionUrl(endpoints, { clientId, postLogoutRedirectUri: `${webOrigin}/`, idToken }),
          ),
      },
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-23'),
      identity,
      now: () => clock.at,
    });
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
  });

  beforeEach(async () => {
    await database.reset();
    clock.at = new Date('2026-11-23T08:00:00.000Z');
    keepClaim = undefined;
    counter = countingResolver(baseResolver);
    sessions = build(false);
  });

  function scoped<T>(person: Person, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
    return withScopedTransaction(
      database.app,
      { tenantId: person.tenantId, userId: person.id, assignment: { level: 'corporate' } },
      baseResolver,
      run,
    );
  }

  async function signIn(person: Person, keep = false): Promise<string> {
    current = person;
    keepClaim = keep ? true : undefined;
    const { url, cookie: oidcCookie } = await sessions.beginSignIn();
    const { searchParams } = new URL(url);
    const { cookies } = await sessions.completeSignIn({
      oidcCookie: readCookie(oidcCookie, 'loomtiq_oidc'),
      code: searchParams.get('nonce') ?? '',
      state: searchParams.get('state') ?? undefined,
      error: undefined,
    });
    const sessionCookie = cookies.find((value) => value.startsWith(`${SESSION_COOKIE}=`));
    if (!sessionCookie) {
      throw new Error('The sign-in set no session cookie.');
    }
    return sessionCookie.split(';')[0] ?? '';
  }

  /** A person signed in once, with the plan the tests read features from. */
  async function newPerson(keep = false): Promise<{ person: Person; cookie: string }> {
    const person = { id: uuidv7(), tenantId: uuidv7(), code: `E-${uuidv7()}` };
    const cookie = await signIn(person, keep);
    await applyEntitlement(database.app, {
      tenantId: person.tenantId,
      operator: { id: uuidv7(), label: 'A. Rao' },
      plan: {
        product: PRODUCT_KEY,
        planCode: 'starter',
        features: ['core'],
        limits: { 'named-user': 50, site: 12 },
        validFrom: '2026-11-01',
        validTo: '2027-10-31',
        state: 'active',
      },
      today: '2026-11-23',
    });
    return { person, cookie };
  }

  async function assign(
    person: Person,
    level: 'branch' | 'corporate',
    options: { roleActive?: boolean } = {},
  ): Promise<void> {
    await scoped(person, async (tx) => {
      const roleId = uuidv7();
      const stamp = { createdBy: person.id, updatedBy: person.id };
      await tx.insert(role).values({
        id: roleId,
        tenantId: person.tenantId,
        code: `r-${roleId}`,
        name: 'Role',
        active: options.roleActive ?? true,
        ...stamp,
      });
      await tx.insert(rolePermission).values(
        grantedKeys.map((key) => ({
          id: uuidv7(),
          tenantId: person.tenantId,
          roleId,
          permissionKey: key,
          ...stamp,
        })),
      );
      await tx.insert(scopeAssignment).values({
        id: uuidv7(),
        tenantId: person.tenantId,
        userId: person.id,
        roleId,
        level,
        branchId: level === 'branch' ? branchOne : null,
        ...stamp,
      });
    });
  }

  const authenticate = (cookie: string) => sessions.authenticate({ headers: { cookie } });

  /** The first request after a grant records the branch the user works in; later ones do not. */
  async function settled(cookie: string) {
    await authenticate(cookie);
    return authenticate(cookie);
  }

  it('PERF-T05 TC1 a cookie request opens five scoped transactions', async () => {
    const { person, cookie } = await newPerson();
    await assign(person, 'branch');
    await settled(cookie);
    counter.reset();
    await authenticate(cookie);
    expect(counter.calls()).toBe(TRANSACTIONS_PER_COOKIE_REQUEST);
  });

  describe('PERF-T05 TC2 the principal and the refusals are as before', () => {
    it.each([
      {
        name: 'a branch user',
        level: 'branch' as const,
        roleActive: true,
        permissions: grantedKeys,
        branches: [branchOne],
        activeBranchId: branchOne,
      },
      {
        name: 'a corporate user',
        level: 'corporate' as const,
        roleActive: true,
        permissions: grantedKeys,
        branches: corporateBranches,
        activeBranchId: corporateBranches[0],
      },
      {
        name: 'a user whose role is inactive',
        level: 'branch' as const,
        roleActive: false,
        permissions: [],
        branches: [branchOne],
        activeBranchId: branchOne,
      },
    ])(
      'PERF-T05 TC2 builds the principal of $name',
      async ({ level, roleActive, permissions, branches, activeBranchId }) => {
        const { person, cookie } = await newPerson();
        await assign(person, level, { roleActive });
        const principal = await settled(cookie);
        expect([...principal.permissions].sort()).toEqual([...permissions].sort());
        expect(principal.branches).toEqual(branches);
        expect(principal.activeBranchId).toBe(activeBranchId);
        expect(principal.scope?.branchIds).toEqual(branches);
        // Features are read for an inactive role too: the plan holds core, not food-ops.
        expect([...principal.features]).toEqual(['core']);
        // The one-transaction read gives what the stand-alone read of the same plan gives.
        const alone = await allowedFeatures(
          { productKey: PRODUCT_KEY, db: database.app, resolver: baseResolver },
          { tenantId: person.tenantId, userId: person.id },
          undefined,
          catalogueModules(catalogue).keys(),
        );
        expect([...alone]).toEqual([...principal.features]);
        expect(principal.userId).toBe(person.id);
      },
    );

    it('PERF-T05 TC2 refuses an expired session with AUTH-007', async () => {
      const { person, cookie } = await newPerson();
      await assign(person, 'branch');
      clock.at = new Date(clock.at.getTime() + 5 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-007' });
    });

    it('PERF-T05 TC2 refuses a locked session with AUTH-011', async () => {
      const { person, cookie } = await newPerson(true);
      await assign(person, 'branch');
      clock.at = new Date(clock.at.getTime() + 5 * MINUTE);
      await expect(authenticate(cookie)).rejects.toMatchObject({ code: 'AUTH-011' });
    });
  });

  describe('PERF-T05 TC3 the bootstrap owner', () => {
    it('PERF-T05 TC3 grants the owner to the first user when bootstrap is on', async () => {
      sessions = build(true);
      const person = { id: uuidv7(), tenantId: uuidv7(), code: `E-${uuidv7()}` };
      const cookie = await signIn(person);
      const principal = await authenticate(cookie);
      expect(principal.permissions.size).toBeGreaterThan(0);
      expect(principal.auth?.assignment.level).toBe('corporate');
    });

    it('PERF-T05 TC3 grants nothing to a second user when bootstrap is on', async () => {
      sessions = build(true);
      const tenantId = uuidv7();
      const first = { id: uuidv7(), tenantId, code: `E-${uuidv7()}` };
      const second = { id: uuidv7(), tenantId, code: `E-${uuidv7()}` };
      await signIn(first);
      const cookie = await signIn(second);
      const principal = await authenticate(cookie);
      expect(principal.permissions.size).toBe(0);
      expect(principal.auth).toBeNull();
    });

    it('PERF-T05 TC3 never counts users when bootstrap is off', async () => {
      const person = { id: uuidv7(), tenantId: uuidv7(), code: `E-${uuidv7()}` };
      const cookie = await signIn(person);
      await settled(cookie);
      counter.reset();
      await authenticate(cookie);
      // Session, user and employee, assignments, then role keys and features: no user count.
      expect(counter.calls()).toBe(4);
    });
  });
});
