import { eq } from 'drizzle-orm';
import { createLocalJWKSet } from 'jose';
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
import { authorisedBranchSchema } from '@loomtiq/contracts';
import type { IdentityDirectory } from '../../application/identity';
import { permissions as accessPermissions } from '../../domain/permissions';
import { AccessService, type AccessRuntime } from '../../application/session';
import type { BranchNameReader } from '../../application/working-context';
import { appUser, role, scopeAssignment } from '../../infra/schema';
import { PRODUCT_KEY } from '../product-key';

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const database = useTestDatabase();

describe('GET /auth/branches: the branches a user may work in', () => {
  let issuer: TestIssuer;
  let sessions: AccessService;
  /** What the org module would hold: every branch of every tenant, so a leak would show. */
  const names = new Map<
    string,
    { code: string; name: string; division?: { id: string; name: string } }
  >();
  const inactive = new Set<string>();
  const reads: { branchId: string; level: string; assignedBranch: string | null }[] = [];

  const resolver: ScopeResolver = {
    async resolve(auth) {
      return auth.assignment.level === 'branch'
        ? { branchIds: [auth.assignment.branchId], companyIds: [] }
        : { branchIds: [], companyIds: [] };
    },
  };

  const branchNames: BranchNameReader = async (caller, branchId) => {
    reads.push({
      branchId,
      level: caller.auth.assignment.level,
      assignedBranch:
        caller.auth.assignment.level === 'branch' ? caller.auth.assignment.branchId : null,
    });
    const found = names.get(branchId);
    if (!found) {
      throw new Error('The branch is not in the caller scope.');
    }
    return {
      id: branchId,
      active: !inactive.has(branchId),
      code: found.code,
      name: found.name,
      division: found.division ?? null,
    };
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
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-23'),
      branchNames,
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
    names.clear();
    inactive.clear();
    reads.length = 0;
  });

  function scoped<T>(tenantId: string, userId: string, run: (tx: AppDatabase) => Promise<T>) {
    return withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      run,
    );
  }

  /** Signs a user in with a bearer token, gives them branch-level roles, and returns the principal reader. */
  async function userWith(tenantId: string, branches: { code: string }[]) {
    const userId = uuidv7();
    const token = await issuer.issueAccessToken({ id: userId, tenantId, loginId: `E-${userId}` });
    await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } });
    const ids = branches.map((branch) => {
      const id = uuidv7();
      names.set(id, { code: branch.code, name: `Branch ${branch.code}` });
      return id;
    });
    if (ids.length > 0) {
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
        await tx.insert(scopeAssignment).values(
          ids.map((branchId) => ({
            tenantId,
            userId,
            roleId,
            level: 'branch' as const,
            branchId,
            createdBy: userId,
            updatedBy: userId,
          })),
        );
      });
    }
    const list = async () =>
      sessions.branches(
        await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } }),
      );
    return { tenantId, userId, ids, list };
  }

  async function setUser(
    tenantId: string,
    userId: string,
    patch: Partial<typeof appUser.$inferInsert>,
  ) {
    await scoped(tenantId, userId, async (tx) => {
      await tx.update(appUser).set(patch).where(eq(appUser.id, userId));
    });
  }

  it('lists only the branches the user is authorised for, by code, each read with its own assignment', async () => {
    const tenantId = uuidv7();
    const mine = await userWith(tenantId, [{ code: 'B2' }, { code: 'B1' }]);
    // A branch nobody here is assigned to is never listed or read.
    names.set(uuidv7(), { code: 'B9', name: 'Not assigned' });
    const listed = await mine.list();
    expect(listed.map((branch) => branch.code)).toEqual(['B1', 'B2']);
    for (const branch of listed) {
      expect(authorisedBranchSchema.parse(branch)).toEqual(branch);
    }
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads.filter((entry) => entry.level === 'branch')) {
      expect(read.assignedBranch).toBe(read.branchId);
    }
  });

  it("never lists another tenant's branches", async () => {
    const mine = await userWith(uuidv7(), [{ code: 'A1' }]);
    const theirs = await userWith(uuidv7(), [{ code: 'Z1' }, { code: 'Z2' }]);
    expect((await mine.list()).map((branch) => branch.code)).toEqual(['A1']);
    expect((await theirs.list()).map((branch) => branch.code)).toEqual(['Z1', 'Z2']);
    // The reader was only ever asked about the caller's own branches.
    const asked = new Set(reads.map((entry) => entry.branchId));
    expect([...asked].every((id) => mine.ids.includes(id) || theirs.ids.includes(id))).toBe(true);
  });

  it('gives each branch its division, and null when it has none', async () => {
    const user = await userWith(uuidv7(), [{ code: 'B1' }, { code: 'B2' }]);
    const division = { id: uuidv7(), name: 'Processing' };
    const first = [...names.entries()].find(([, value]) => value.code === 'B1');
    if (first) {
      first[1].division = division;
    }
    expect((await user.list()).map((branch) => branch.division)).toEqual([division, null]);
  });

  it('is an empty list for a user with no branch', async () => {
    const nobody = await userWith(uuidv7(), []);
    expect(await nobody.list()).toEqual([]);
  });

  it('never lists an inactive branch, and never marks one as the default', async () => {
    const user = await userWith(uuidv7(), [{ code: 'B1' }, { code: 'B2' }]);
    const [first, second] = [...names.entries()]
      .sort((a, b) => a[1].code.localeCompare(b[1].code))
      .map(([id]) => id);
    inactive.add(first ?? '');
    // It is the configured default and the last used, and still not offered.
    await setUser(user.tenantId, user.userId, {
      previousSignInAt: new Date('2026-11-01T00:00:00Z'),
      defaultBranchId: first ?? null,
      activeLevel: 'branch',
      activeBranchId: first ?? null,
      activeCompanyId: null,
    });
    const listed = await user.list();
    expect(listed.map((branch) => branch.code)).toEqual(['B2']);
    expect(listed.some((branch) => branch.isDefault)).toBe(false);
    expect(second).toBeTruthy();
  });

  describe('isDefault follows the default rule', () => {
    it('marks nothing on a first sign-in with several branches and no configured default', async () => {
      const user = await userWith(uuidv7(), [{ code: 'B1' }, { code: 'B2' }]);
      expect((await user.list()).map((branch) => branch.isDefault)).toEqual([false, false]);
    });

    it('marks the configured default, and ignores one the user can no longer reach', async () => {
      const user = await userWith(uuidv7(), [{ code: 'B1' }, { code: 'B2' }]);
      const second = [...names.entries()].find(([, value]) => value.code === 'B2')?.[0] ?? '';
      await setUser(user.tenantId, user.userId, { defaultBranchId: second });
      const listed = await user.list();
      expect(listed.filter((branch) => branch.isDefault).map((branch) => branch.code)).toEqual([
        'B2',
      ]);
      await setUser(user.tenantId, user.userId, { defaultBranchId: uuidv7() });
      expect((await user.list()).some((branch) => branch.isDefault)).toBe(false);
    });

    it('marks the last used branch for a returning user, ahead of the configured default', async () => {
      const user = await userWith(uuidv7(), [{ code: 'B1' }, { code: 'B2' }]);
      const [first, second] = [...names.entries()]
        .sort((a, b) => a[1].code.localeCompare(b[1].code))
        .map(([id]) => id);
      await setUser(user.tenantId, user.userId, {
        previousSignInAt: new Date('2026-11-01T00:00:00Z'),
        defaultBranchId: first ?? null,
      });
      // The request's own default rule recorded the first branch as the last used; make it the second.
      await setUser(user.tenantId, user.userId, {
        activeLevel: 'branch',
        activeBranchId: second ?? null,
        activeCompanyId: null,
      });
      const listed = await user.list();
      expect(listed.filter((branch) => branch.isDefault).map((branch) => branch.code)).toEqual([
        'B2',
      ]);
    });
  });
});
