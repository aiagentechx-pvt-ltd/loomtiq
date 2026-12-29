import { eq } from 'drizzle-orm';
import { createLocalJWKSet } from 'jose';
import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import {
  authorizeUrl,
  createAccessTokenVerifier,
  endSessionUrl,
  PermissionCatalogue,
  type OidcEndpoints,
} from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import { WriteError } from '@loomtiq/write';
import { userPreferencesSchema, type UserPreferences } from '@loomtiq/contracts';
import type { IdentityDirectory } from '../../application/identity';
import { permissions as accessPermissions } from '../../domain/permissions';
import { AccessService, type AccessRuntime } from '../../application/session';
import { role, scopeAssignment, userPreference } from '../../infra/schema';
import { PRODUCT_KEY } from '../product-key';

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const database = useTestDatabase();

const empty: UserPreferences = {
  startOn: null,
  home: null,
  quickAccess: null,
  pinnedModules: null,
  shellLayout: null,
  savedViews: null,
};

const sampleHome = {
  widgets: [{ id: 'working-context', span: 12 as const }],
  suggestions: 'shown' as const,
  dismissed: [],
};

describe('User preferences (SHELL-T01)', () => {
  let issuer: TestIssuer;
  let sessions: AccessService;

  const resolver: ScopeResolver = {
    async resolve(auth) {
      return auth.assignment.level === 'branch'
        ? { branchIds: [auth.assignment.branchId], companyIds: [] }
        : { branchIds: [], companyIds: [] };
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
    catalogue.register(accessPermissions);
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
    const iss = issuer.issuer;
    const endpoints: OidcEndpoints = {
      issuer: iss,
      authorizationEndpoint: `${iss}/authorize`,
      tokenEndpoint: `${iss}/token`,
      endSessionEndpoint: `${iss}/end`,
      jwksUri: `${iss}/jwks`,
    };
    sessions = new AccessService({
      db: database.app,
      productKey: PRODUCT_KEY,
      runtime,
      catalogue,
      resolver,
      verifier,
      oidc: {
        authorizationUrl: (input) =>
          Promise.resolve(
            authorizeUrl(endpoints, {
              clientId,
              redirectUri: runtime.redirectUri,
              audience: runtime.audience,
              ...input,
            }),
          ),
        exchangeCode: () => Promise.reject(new Error('not used')),
        refresh: () => Promise.reject(new Error('not used')),
        endSessionUrl: (idToken: string) =>
          Promise.resolve(
            endSessionUrl(endpoints, {
              clientId,
              postLogoutRedirectUri: runtime.postLogoutRedirectUri,
              idToken,
            }),
          ),
      },
      businessToday: () => Promise.resolve('2026-11-23'),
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
    });
  });

  beforeEach(async () => {
    await database.reset();
  });

  function scoped<T>(tenantId: string, userId: string, run: (tx: AppDatabase) => Promise<T>) {
    return withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      run,
    );
  }

  /** A signed-in user with a corporate assignment so `authenticated` writes are allowed. */
  async function signedInUser(tenantId = uuidv7()) {
    const userId = uuidv7();
    const loginId = `E-${userId}`;
    const token = await issuer.issueAccessToken({ id: userId, tenantId, loginId });
    await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } });
    await scoped(tenantId, userId, async (tx) => {
      const roleId = uuidv7();
      await tx.insert(role).values({
        id: roleId,
        tenantId,
        code: `r-${roleId}`,
        name: 'Role',
        createdBy: userId,
        updatedBy: userId,
      });
      await tx.insert(scopeAssignment).values({
        tenantId,
        userId,
        roleId,
        level: 'corporate',
        createdBy: userId,
        updatedBy: userId,
      });
    });
    const principal = () =>
      sessions.authenticate({ headers: { authorization: `Bearer ${token}` } });
    return {
      tenantId,
      userId,
      loginId,
      principal,
      read: async () => sessions.preferences(await principal()),
      patch: async (body: unknown) => sessions.updatePreferences(await principal(), body),
    };
  }

  async function fieldsOf(promise: Promise<unknown>) {
    const error = await promise.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(WriteError);
    return (error as WriteError).fields;
  }

  async function historyOf(user: Awaited<ReturnType<typeof signedInUser>>, entityId: string) {
    return withAuditedTransaction(
      database.app,
      { tenantId: user.tenantId, userId: user.userId, assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: user.userId, label: user.loginId },
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'access', entity: 'user_preference', entityId, limit: 50 },
          [],
        ),
    );
  }

  async function preferenceRowId(user: Awaited<ReturnType<typeof signedInUser>>): Promise<string> {
    const rows = await scoped(user.tenantId, user.userId, (tx) =>
      tx
        .select({ id: userPreference.id })
        .from(userPreference)
        .where(eq(userPreference.userId, user.userId)),
    );
    const id = rows[0]?.id;
    if (!id) {
      throw new Error('Expected a user_preference row.');
    }
    return id;
  }

  it('SHELL-T01 TC1 reads every key as null when nothing is stored', async () => {
    const user = await signedInUser();
    expect(userPreferencesSchema.parse(await user.read())).toEqual(empty);
  });

  it('SHELL-T01 TC2 patches one key, clears it with null, and leaves others alone', async () => {
    const user = await signedInUser();
    const withHome = await user.patch({ home: sampleHome });
    expect(withHome).toEqual({ ...empty, home: sampleHome });
    expect(await user.read()).toEqual(withHome);

    const cleared = await user.patch({ home: null });
    expect(cleared.home).toBeNull();
    expect(await user.read()).toEqual(empty);

    await user.patch({ home: sampleHome });
    const withQuick = await user.patch({ quickAccess: ['access.users'] });
    expect(withQuick).toEqual({
      ...empty,
      home: sampleHome,
      quickAccess: ['access.users'],
    });
  });

  it('SHELL-T01 TC3 refuses an unknown key, shellLayout, and too many widgets', async () => {
    const user = await signedInUser();
    expect(await fieldsOf(user.patch({ colour: 'red' }))).toEqual([
      expect.objectContaining({ field: expect.stringMatching(/colour|body/) }),
    ]);
    expect(await fieldsOf(user.patch({ shellLayout: { a: 1 } }))).toEqual([
      expect.objectContaining({ field: 'shellLayout' }),
    ]);
    const widgets = Array.from({ length: 25 }, (_, i) => ({ id: `w${i}`, span: 3 as const }));
    expect(
      await fieldsOf(
        user.patch({
          home: { widgets, suggestions: 'shown', dismissed: [] },
        }),
      ),
    ).toEqual([expect.objectContaining({ field: 'home.widgets' })]);
    expect(await user.read()).toEqual(empty);
  });

  it('SHELL-T01 TC4 keeps two users of one tenant on their own rows', async () => {
    const tenantId = uuidv7();
    const first = await signedInUser(tenantId);
    const second = await signedInUser(tenantId);
    await first.patch({ startOn: 'home' });
    await second.patch({ startOn: 'organisation' });
    expect(await first.read()).toEqual({ ...empty, startOn: 'home' });
    expect(await second.read()).toEqual({ ...empty, startOn: 'organisation' });
  });

  it('SHELL-T01 TC5 audits each PATCH with the changed key names only', async () => {
    const user = await signedInUser();
    await user.patch({ home: sampleHome, quickAccess: ['access.users'] });
    const id = await preferenceRowId(user);
    const history = await historyOf(user, id);
    const names = history.items
      .filter((item) => item.fieldName !== 'write_outcome')
      .map((item) => [item.fieldName, item.before, item.after]);
    expect(names).toEqual(
      expect.arrayContaining([
        ['home', null, true],
        ['quick_access', null, true],
      ]),
    );
    expect(names.every((entry) => entry[2] === true || entry[2] === 'updated')).toBe(true);
    expect(JSON.stringify(names)).not.toContain('working-context');
    expect(JSON.stringify(names)).not.toContain('access.users');
  });

  it('SHELL-T01 TC6 reads a stored home that no longer parses as null and keeps quickAccess', async () => {
    const user = await signedInUser();
    await user.patch({ quickAccess: ['access.roles'] });
    await scoped(user.tenantId, user.userId, (tx) =>
      tx
        .update(userPreference)
        .set({
          preferences: {
            home: {
              widgets: [{ id: 'broken', span: 9 }],
              suggestions: 'shown',
              dismissed: [],
            },
            quickAccess: ['access.roles'],
          },
        })
        .where(eq(userPreference.userId, user.userId)),
    );
    expect(await user.read()).toEqual({
      ...empty,
      home: null,
      quickAccess: ['access.roles'],
    });
  });

  it('#1837 TC1 stores a view', async () => {
    const user = await signedInUser();
    await user.patch({ home: sampleHome });
    const view = {
      name: 'Navy twill',
      filters: { search: 'twill', stateKey: 'available' },
      grouping: 'item_lot' as const,
    };
    const saved = await user.patch({ savedViews: [view] });
    expect(saved).toEqual({ ...empty, home: sampleHome, savedViews: [view] });
    expect(await user.read()).toEqual(saved);
  });

  it('#1837 TC2 keeps views personal', async () => {
    const tenantId = uuidv7();
    const first = await signedInUser(tenantId);
    const second = await signedInUser(tenantId);
    const view = {
      name: 'Rack A1',
      filters: { locationId: '0199b2a0-7c31-7abc-8def-000000000010' },
      grouping: 'place' as const,
    };
    await first.patch({ savedViews: [view] });
    expect((await first.read()).savedViews).toEqual([view]);
    expect((await second.read()).savedViews).toBeNull();
  });

  it('#1837 TC3 survives an old view', async () => {
    const user = await signedInUser();
    await user.patch({ quickAccess: ['access.roles'] });
    await scoped(user.tenantId, user.userId, (tx) =>
      tx
        .update(userPreference)
        .set({
          preferences: {
            quickAccess: ['access.roles'],
            savedViews: [{ name: 'Broken', filters: {}, grouping: 'customer_order' }],
          },
        })
        .where(eq(userPreference.userId, user.userId)),
    );
    expect(await user.read()).toEqual({
      ...empty,
      quickAccess: ['access.roles'],
      savedViews: null,
    });
  });

  it('SHELL-T01 TC7 lets two concurrent PATCHes of different keys both land', async () => {
    const user = await signedInUser();
    const outcomes = await Promise.all([
      user.patch({ home: sampleHome }),
      user.patch({ quickAccess: ['access.users'] }),
    ]);
    expect(outcomes).toHaveLength(2);
    expect(await user.read()).toEqual({
      ...empty,
      home: sampleHome,
      quickAccess: ['access.users'],
    });
  });
});
