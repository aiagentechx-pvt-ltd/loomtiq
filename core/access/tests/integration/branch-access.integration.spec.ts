import { and, eq } from 'drizzle-orm';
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
import { branchAccessSchema } from '@loomtiq/contracts';
import type { IdentityDirectory } from '../../application/identity';
import { permissions as accessPermissions } from '../../domain/permissions';
import { AccessService, type AccessDeps, type AccessRuntime } from '../../application/session';
import type { BranchNameListReader, BranchNameReader } from '../../application/working-context';
import { appUser, branchAccessRequest, role, scopeAssignment } from '../../infra/schema';
import { PRODUCT_KEY } from '../product-key';

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const database = useTestDatabase();

describe('Branch access for a user with no branch', () => {
  let issuer: TestIssuer;
  let sessions: AccessService;
  let listSessions: AccessService;
  let deps: AccessDeps;
  /** What the org module would hold, by tenant and branch id. */
  const names = new Map<string, { tenantId: string; code: string; name: string }>();
  /** When set, every name read fails, as an org outage would. */
  let namesDown = false;

  const resolver: ScopeResolver = {
    async resolve(auth) {
      return auth.assignment.level === 'branch'
        ? { branchIds: [auth.assignment.branchId], companyIds: [] }
        : { branchIds: [], companyIds: [] };
    },
  };

  const branchNames: BranchNameReader = async (caller, branchId) => {
    const found = names.get(branchId);
    if (namesDown || !found || found.tenantId !== caller.auth.tenantId) {
      throw new Error('The branch is not in the caller scope.');
    }
    return { id: branchId, active: true, code: found.code, name: found.name, division: null };
  };

  const branchNameList: BranchNameListReader = (caller, branchIds) =>
    Promise.all(branchIds.map((branchId) => branchNames(caller, branchId)));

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
    deps = {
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
    };
    sessions = new AccessService({ ...deps, branchNames });
    listSessions = new AccessService({ ...deps, branchNames, branchNameList });
  });

  beforeEach(async () => {
    await database.reset();
    names.clear();
    namesDown = false;
  });

  function scoped<T>(tenantId: string, userId: string, run: (tx: AppDatabase) => Promise<T>) {
    return withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      run,
    );
  }

  /** A signed-in user with no grant at all: the first sign-in makes their access row. */
  async function newUser(tenantId = uuidv7(), service: AccessService = sessions) {
    const userId = uuidv7();
    const loginId = `E-${userId}`;
    const token = await issuer.issueAccessToken({ id: userId, tenantId, loginId });
    const principal = (branch?: string) =>
      service.authenticate({
        headers: {
          authorization: `Bearer ${token}`,
          ...(branch ? { 'x-loomtiq-branch': branch } : {}),
        },
      });
    await principal();
    return {
      tenantId,
      userId,
      loginId,
      principal,
      read: async () => service.branchAccess(await principal()),
      send: async (body: unknown) => service.requestBranchAccess(await principal(), body),
    };
  }

  type User = Awaited<ReturnType<typeof newUser>>;

  /** Assigns the user one branch (a new one, or `branchId` again) and returns the assignment. */
  async function give(user: User, code: string, branchId = uuidv7()) {
    names.set(branchId, { tenantId: user.tenantId, code, name: `Branch ${code}` });
    const assignmentId = uuidv7();
    await scoped(user.tenantId, user.userId, async (tx) => {
      const roleId = uuidv7();
      await tx.insert(role).values({
        id: roleId,
        tenantId: user.tenantId,
        code: `r-${roleId}`,
        name: 'Role',
        createdBy: user.userId,
        updatedBy: user.userId,
      });
      await tx.insert(scopeAssignment).values({
        id: assignmentId,
        tenantId: user.tenantId,
        userId: user.userId,
        roleId,
        level: 'branch',
        branchId,
        createdBy: user.userId,
        updatedBy: user.userId,
      });
    });
    return { branchId, assignmentId };
  }

  /** Gives the user one branch and has a request that names it work in it, then takes it away. */
  async function workThenLose(user: User, code = '1001', again?: string) {
    const { branchId, assignmentId } = await give(user, code, again);
    expect((await user.principal(branchId)).activeBranchId).toBe(branchId);
    await scoped(user.tenantId, user.userId, (tx) =>
      tx.delete(scopeAssignment).where(eq(scopeAssignment.id, assignmentId)),
    );
    expect((await user.principal()).activeBranchId).toBeNull();
    return branchId;
  }

  async function answer(
    user: User,
    patch: Partial<typeof branchAccessRequest.$inferInsert>,
  ): Promise<void> {
    await scoped(user.tenantId, user.userId, (tx) =>
      tx
        .update(branchAccessRequest)
        .set({ answeredAt: new Date(), ...patch })
        .where(
          and(
            eq(branchAccessRequest.userId, user.userId),
            eq(branchAccessRequest.status, 'waiting'),
          ),
        ),
    );
  }

  async function fieldsOf(promise: Promise<unknown>) {
    const error = await promise.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(WriteError);
    expect((error as WriteError).status).toBe(400);
    return (error as WriteError).fields;
  }

  it('is never-assigned for a user who has never worked in a branch', async () => {
    const user = await newUser();
    const state = await user.read();
    expect(branchAccessSchema.parse(state)).toEqual({
      state: 'never-assigned',
      lostBranch: null,
      request: null,
    });
  });

  it('lets a user with no grant send a request, and audits it', async () => {
    const user = await newUser();
    const state = await user.send({
      branchText: '  Riverside plant ',
      note: 'I joined the processing team on 16/11/2026.',
    });
    expect(branchAccessSchema.parse(state).state).toBe('waiting');
    expect(state.request).toMatchObject({
      branchText: 'Riverside plant',
      note: 'I joined the processing team on 16/11/2026.',
      status: 'waiting',
      answeredAt: null,
      deskNote: null,
      branch: null,
    });
    expect(await user.read()).toEqual(state);
    const id = state.request?.id ?? '';
    const history = await withAuditedTransaction(
      database.app,
      { tenantId: user.tenantId, userId: user.userId, assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: user.userId, label: user.loginId },
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'access', entity: 'branch_access_request', entityId: id, limit: 50 },
          [],
        ),
    );
    expect(history.items.map((item) => [item.fieldName, item.after])).toEqual(
      expect.arrayContaining([
        ['branch_text', 'Riverside plant'],
        ['status', 'waiting'],
      ]),
    );
  });

  it('asks for the branch, and keeps nothing, when it is blank', async () => {
    const user = await newUser();
    expect(await fieldsOf(user.send({ branchText: '  ' }))).toEqual([
      { field: 'branchText', message: 'access.branchAccess.error.branchRequired' },
    ]);
    expect((await user.read()).state).toBe('never-assigned');
  });

  it('keeps one waiting request, also when two are sent at once', async () => {
    const user = await newUser();
    const results = await Promise.allSettled([
      user.send({ branchText: 'Riverside plant' }),
      user.send({ branchText: 'Oakdale dyeing unit' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((result) => result.status === 'rejected');
    expect((refused as PromiseRejectedResult).reason).toBeInstanceOf(WriteError);
    expect(((refused as PromiseRejectedResult).reason as WriteError).fields).toEqual([
      { field: 'branchText', message: 'access.branchAccess.error.alreadyWaiting' },
    ]);
    expect(await fieldsOf(user.send({ branchText: 'Northgate' }))).toEqual([
      { field: 'branchText', message: 'access.branchAccess.error.alreadyWaiting' },
    ]);
  });

  it('shows a declined request with the desk note, and lets the user ask again', async () => {
    const user = await newUser();
    await user.send({ branchText: 'Riverside plant' });
    await answer(user, { status: 'declined', deskNote: 'Request again from 23/11/2026.' });
    const declined = await user.read();
    expect(declined.state).toBe('declined');
    expect(declined.request?.deskNote).toBe('Request again from 23/11/2026.');
    expect(declined.request?.answeredAt).not.toBeNull();
    const again = await user.send({ branchText: 'Riverside plant' });
    expect(again.state).toBe('waiting');
    expect(again.request?.id).not.toBe(declined.request?.id);
  });

  it('names the branch an approved request assigned once the user can work in it', async () => {
    const user = await newUser();
    await user.send({ branchText: 'Riverside plant' });
    const branchId = uuidv7();
    await answer(user, { status: 'approved', branchId });
    const before = await user.read();
    expect(before.state).toBe('approved');
    expect(before.request?.branch).toBeNull();
    const { assignmentId } = await give(user, '1001', branchId);
    // "Open Riverside plant" opens the branch in the tab.
    await user.principal(branchId);
    const after = await user.read();
    expect(after.state).toBe('approved');
    expect(after.request?.branch).toEqual({
      id: branchId,
      code: '1001',
      name: 'Branch 1001',
      division: null,
    });
    // Losing that branch later is a withdrawal, not the old approval.
    await scoped(user.tenantId, user.userId, (tx) =>
      tx.delete(scopeAssignment).where(eq(scopeAssignment.id, assignmentId)),
    );
    expect((await user.read()).state).toBe('withdrawn');
  });

  it('is withdrawn, naming the branch, when the only branch the user worked in is taken away', async () => {
    const user = await newUser();
    const lost = await workThenLose(user);
    expect(await user.read()).toEqual({
      state: 'withdrawn',
      lostBranch: { id: lost, code: '1001', name: 'Branch 1001' },
      request: null,
    });
  });

  async function lastBranchRow(user: User) {
    const rows = await scoped(user.tenantId, user.userId, (tx) =>
      tx.select().from(appUser).where(eq(appUser.id, user.userId)),
    );
    return rows[0];
  }

  it('still lets a request through when the branch name cannot be read, and is withdrawn unnamed', async () => {
    const user = await newUser();
    namesDown = true;
    const lost = await workThenLose(user, '1001');
    expect(await lastBranchRow(user)).toMatchObject({
      lastBranchId: lost,
      lastBranchCode: null,
      lastBranchName: null,
    });
    expect(await user.read()).toEqual({ state: 'withdrawn', lostBranch: null, request: null });
  });

  it('keeps the name it has when the same branch is entered again and the read fails', async () => {
    const user = await newUser();
    const { branchId } = await give(user, '1001');
    await user.principal(branchId);
    namesDown = true;
    // A request with no header falls back to the stored branch: a focus change that reads the name again.
    await scoped(user.tenantId, user.userId, (tx) =>
      tx
        .update(appUser)
        .set({ activeLevel: null, activeBranchId: null, activeCompanyId: null })
        .where(eq(appUser.id, user.userId)),
    );
    await user.principal(branchId);
    expect(await lastBranchRow(user)).toMatchObject({
      lastBranchId: branchId,
      lastBranchCode: '1001',
      lastBranchName: 'Branch 1001',
    });
  });

  it("does not keep the default rule's own pick on a first sign-in as a branch worked in", async () => {
    const user = await newUser();
    const { branchId, assignmentId } = await give(user, '1001');
    // No header: the default rule picks the only branch, on the user's first sign-in.
    expect((await user.principal()).activeBranchId).toBe(branchId);
    await scoped(user.tenantId, user.userId, (tx) =>
      tx.delete(scopeAssignment).where(eq(scopeAssignment.id, assignmentId)),
    );
    expect((await user.read()).state).toBe('never-assigned');
  });

  it('keeps a waiting request in view after a branch came and went, so the user is never stuck', async () => {
    const user = await newUser();
    const sent = await user.send({ branchText: 'Riverside plant' });
    // An administrator assigns a branch on the Users screen, the user works in it, and it is removed.
    await workThenLose(user, '1001');
    const state = await user.read();
    expect(state.state).toBe('waiting');
    expect(state.request?.id).toBe(sent.request?.id);
  });

  it('is withdrawn again when the same branch is regained after a declined request and lost', async () => {
    const user = await newUser();
    const lost = await workThenLose(user, '1001');
    await user.send({ branchText: 'Branch 1001' });
    await answer(user, { status: 'declined' });
    expect((await user.read()).state).toBe('declined');
    await workThenLose(user, '1001', lost);
    expect(await user.read()).toEqual({
      state: 'withdrawn',
      lostBranch: { id: lost, code: '1001', name: 'Branch 1001' },
      request: null,
    });
  });

  it('refuses the lost branch as a header, so the web app drops it and asks again', async () => {
    const user = await newUser();
    const lost = await workThenLose(user);
    await expect(user.principal(lost)).rejects.toMatchObject({ code: 'AUTH-006' });
    expect((await user.read()).state).toBe('withdrawn');
  });

  it('follows a request sent after the branch was lost, and forgets one a later branch settled', async () => {
    const user = await newUser();
    await workThenLose(user, '1001');
    await user.send({ branchText: 'Riverside plant' });
    expect((await user.read()).state).toBe('waiting');
    await answer(user, { status: 'declined' });
    expect((await user.read()).state).toBe('declined');
    // An administrator gives a branch; the user works in it and later loses it again.
    const second = await workThenLose(user, '1002');
    expect(await user.read()).toEqual({
      state: 'withdrawn',
      lostBranch: { id: second, code: '1002', name: 'Branch 1002' },
      request: null,
    });
  });

  it('refuses a request from a user who has a branch', async () => {
    const user = await newUser();
    await give(user, '1001');
    expect(await fieldsOf(user.send({ branchText: 'Oakdale' }))).toEqual([
      { field: 'branchText', message: 'access.branchAccess.error.notNeeded' },
    ]);
  });

  it("never shows another user's request", async () => {
    const tenantId = uuidv7();
    const asker = await newUser(tenantId);
    const other = await newUser(tenantId);
    await asker.send({ branchText: 'Riverside plant' });
    expect((await other.read()).state).toBe('never-assigned');
    const rows = await scoped(tenantId, other.userId, (tx) =>
      tx.select().from(appUser).where(eq(appUser.id, other.userId)),
    );
    expect(rows[0]?.lastBranchId).toBeNull();
  });

  describe('PERF-F02 TC6 the list reader gives the same branch access', () => {
    it('PERF-F02 TC6 reads the same state for a user with no branch, and a user who lost one', async () => {
      const single = await newUser();
      const list = await newUser(uuidv7(), listSessions);
      expect(branchAccessSchema.parse(await list.read())).toEqual(await single.read());
      const lostSingle = await workThenLose(single, '1001');
      const lostList = await workThenLose(list, '1001');
      for (const [user, lost] of [
        [single, lostSingle],
        [list, lostList],
      ] as const) {
        expect(await user.read()).toEqual({
          state: 'withdrawn',
          lostBranch: { id: lost, code: '1001', name: 'Branch 1001' },
          request: null,
        });
      }
    });

    it('PERF-F02 TC6 sends a request for a user with no branch, and refuses one with a branch', async () => {
      const single = await newUser();
      const list = await newUser(uuidv7(), listSessions);
      const body = { branchText: 'Riverside plant', note: 'I joined the processing team.' };
      const { request: sent } = await single.send(body);
      const { request: listSent } = await list.send(body);
      const withoutIdentity = (request: typeof sent) => ({ ...request, id: null, sentAt: null });
      expect(withoutIdentity(listSent)).toEqual(withoutIdentity(sent));
      const withBranch = await newUser(uuidv7(), listSessions);
      await give(withBranch, '1001');
      expect(await fieldsOf(withBranch.send({ branchText: 'Oakdale' }))).toEqual([
        { field: 'branchText', message: 'access.branchAccess.error.notNeeded' },
      ]);
    });
  });
});
