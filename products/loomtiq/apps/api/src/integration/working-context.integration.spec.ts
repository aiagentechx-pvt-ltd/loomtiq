import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import { createAccessTokenVerifier, PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { createFiscalYear } from '@loomtiq/periods';
import {
  applyOrgSeed,
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import type { IdentityDirectory } from '@loomtiq/access';
import {
  authorisedBranchSchema,
  BRANCH_HEADER,
  branchAccessSchema,
  workingContextSchema,
} from '@loomtiq/contracts';
import { orgScopeResolver, setBranchTimeZone } from '@loomtiq/org';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import { plainDateIn } from '../business-date';
import type { AppEnv } from '../env';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';

interface Reply {
  status: number;
  body: Record<string, unknown> & { data?: unknown };
}

type Assignment =
  | { level: 'corporate' }
  | { level: 'company'; companyId: string }
  | { level: 'branch'; branchId: string }
  | { level: 'unit'; unitId: string };

const identity: IdentityDirectory = {
  createLogin: () => Promise.reject(new Error('not used')),
  issueTemporaryPassword: () => Promise.reject(new Error('not used')),
  updateLogin: () => Promise.resolve(),
  discardLogin: () => Promise.resolve(),
  revokeSessions: () => Promise.resolve(),
  disableLogin: () => Promise.resolve(),
  enableLogin: () => Promise.resolve(),
  findLoginUserId: () => Promise.resolve(null),
  readPolicy: () => Promise.reject(new Error('not used')),
  savePolicy: () => Promise.reject(new Error('not used')),
  listNotices: () => Promise.reject(new Error('not used')),
  readNotice: () => Promise.reject(new Error('not used')),
  createNotice: () => Promise.reject(new Error('not used')),
  saveNotice: () => Promise.reject(new Error('not used')),
  changePassword: () => Promise.reject(new Error('not used')),
  takeSignInEvents: () => Promise.resolve([]),
  acknowledgeSignInEvents: () => Promise.resolve(),
  readPasswordChangedAt: () => Promise.resolve(null),
  countOtherSessions: () => Promise.resolve(0),
  endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
  endSignIns: () => Promise.resolve(),
  checkUnlockPassword: () => Promise.reject(new Error('not used')),
};

describe('working context: the branch per tab and GET /auth/context', () => {
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;
  let resolver: ScopeResolver;

  function home(): SeededTenant {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('the fixture needs a tenant');
    }
    return tenant;
  }

  function away(): SeededTenant {
    const tenant = database.fixture.tenants[1];
    if (!tenant) {
      throw new Error('the fixture needs a second tenant');
    }
    return tenant;
  }

  /** The home tenant's branches in the order the default rule takes them (by id). */
  function branches(): [SeededTenant['branches'][number], SeededTenant['branches'][number]] {
    const sorted = [...home().branches].sort((left, right) => left.id.localeCompare(right.id));
    const [first, second] = sorted;
    if (!first || !second) {
      throw new Error('the fixture needs two branches');
    }
    return [first, second];
  }

  async function sql<T extends Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ): Promise<T[]> {
    const client = new Client({ connectionString: database.adminUrl });
    await client.connect();
    try {
      return (await client.query(text, values)).rows as T[];
    } finally {
      await client.end();
    }
  }

  /** A user with a role that holds no key: the routes under test only need a signed-in user. */
  async function makeUser(
    code: string,
    assignments: Assignment[],
    options: { defaultBranchId?: string; tenant?: SeededTenant } = {},
  ): Promise<{ id: string; token: () => Promise<string> }> {
    const tenant = options.tenant ?? home();
    const id = uuidv7();
    const roleId = uuidv7();
    await sql(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         default_branch_id, created_by, updated_by)
       values ($1, $2, $3, lower($3), $4, $5, $1, $1)`,
      [id, tenant.id, code, `Name of ${code}`, options.defaultBranchId ?? null],
    );
    await sql(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, $3, $3, $4, $4)`,
      [roleId, tenant.id, `role-${code}`, id],
    );
    for (const assignment of assignments) {
      await sql(
        `insert into access.scope_assignment
           (id, tenant_id, user_id, role_id, level, branch_id, company_id, unit_id, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $3, $3)`,
        [
          uuidv7(),
          tenant.id,
          id,
          roleId,
          assignment.level,
          'branchId' in assignment ? assignment.branchId : null,
          'companyId' in assignment ? assignment.companyId : null,
          'unitId' in assignment ? assignment.unitId : null,
        ],
      );
    }
    return {
      id,
      token: () => issuer.issueAccessToken({ id, tenantId: tenant.id, loginId: code }),
    };
  }

  async function call(
    method: string,
    path: string,
    bearer: string,
    options: { branch?: string; body?: unknown } = {},
  ): Promise<Reply> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${bearer}`,
        ...(options.branch === undefined ? {} : { [BRANCH_HEADER]: options.branch }),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as Reply['body']) : {} };
  }

  async function contextOf(bearer: string, branch?: string) {
    const reply = await call(
      'GET',
      '/auth/context',
      bearer,
      branch === undefined ? {} : { branch },
    );
    expect(reply.status).toBe(200);
    return workingContextSchema.parse(reply.body.data);
  }

  async function activeBranchOf(bearer: string, branch?: string): Promise<string | null> {
    const reply = await call('GET', '/auth/menu', bearer, branch === undefined ? {} : { branch });
    expect(reply.status).toBe(200);
    return reply.body.activeBranchId as string | null;
  }

  /** The branch names `branch-labels` shows: a read under the request's own row-level security. */
  async function visibleBranches(bearer: string, branch?: string): Promise<string[]> {
    const reply = await call(
      'GET',
      '/v1/master-data/organisation/branch-labels',
      bearer,
      branch === undefined ? {} : { branch },
    );
    expect(reply.status).toBe(200);
    const data = reply.body.data as { branches: { id: string }[] };
    return data.branches.map((item) => item.id).sort();
  }

  async function storedFocus(userId: string) {
    const rows = await sql<{ active_branch_id: string | null; version: number }>(
      'select active_branch_id, version from access.app_user where id = $1',
      [userId],
    );
    const row = rows[0];
    if (!row) {
      throw new Error('the user row is missing');
    }
    return row;
  }

  async function setZone(branchId: string, timeZone: string): Promise<void> {
    const head = home().users.corporate;
    await setBranchTimeZone(
      {
        db: database.app,
        auth: { tenantId: home().id, userId: head.id, assignment: head.assignment },
        resolver,
        catalogue: new PermissionCatalogue(),
        granted: new Set(),
        actor: { type: 'user', id: head.id, label: head.email },
      },
      branchId,
      { version: 1, timeZone },
    );
  }

  /** A fiscal year that holds today, for the company of the branch. */
  async function seedYear(tenant: SeededTenant, companyId: string) {
    const head = tenant.users.corporate;
    const startYear = new Date().getUTCFullYear();
    return withScopedTransaction(
      database.app,
      { tenantId: tenant.id, userId: head.id, assignment: head.assignment },
      resolver,
      (tx) =>
        createFiscalYear(tx, {
          tenantId: tenant.id,
          companyId,
          actorId: head.id,
          startMonth: 1,
          startYear,
        }),
    );
  }

  /**
   * company > division > (hidden levels) > branch for `branchId`, and a second division with no
   * branch under it. Returns the two divisions.
   */
  async function seedDivisions(companyId: string, branchId: string) {
    const tenantId = home().id;
    const actor = home().users.corporate.id;
    const division = uuidv7();
    const empty = uuidv7();
    const zoneOfRegion = uuidv7();
    const region = uuidv7();
    const zone = uuidv7();
    const unit = async (
      id: string,
      level: string,
      code: string | null,
      name: string | null,
      hidden: boolean,
      defaultFor: string | null,
    ) =>
      sql(
        `insert into org.unit (id, tenant_id, level, code, name, hidden, active_from, default_for,
           created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, '2000-01-01', $7, $8, $8)`,
        [id, tenantId, level, code, name, hidden, defaultFor, actor],
      );
    const link = async (child: string, childLevel: string, parent: string, parentLevel: string) =>
      sql(
        `insert into org.unit_link (id, tenant_id, child_id, child_level, parent_id, parent_level,
           valid_from, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, '2000-01-01', $7, $7)`,
        [uuidv7(), tenantId, child, childLevel, parent, parentLevel, actor],
      );
    await unit(companyId, 'company', null, null, false, null);
    await unit(branchId, 'branch', null, null, false, null);
    await unit(division, 'division', 'DIV-N', 'North Division', false, null);
    await unit(empty, 'division', 'DIV-E', 'Empty Division', false, null);
    await unit(zoneOfRegion, 'region_zone', null, null, true, division);
    await unit(region, 'region', null, null, true, zoneOfRegion);
    await unit(zone, 'zone', null, null, true, region);
    await link(division, 'division', companyId, 'company');
    await link(empty, 'division', companyId, 'company');
    await link(zoneOfRegion, 'region_zone', division, 'division');
    await link(region, 'region', zoneOfRegion, 'region_zone');
    await link(zone, 'zone', region, 'region');
    await link(branchId, 'branch', zone, 'zone');
    return { division, empty };
  }

  beforeAll(async () => {
    resolver = orgScopeResolver(database.app);
    issuer = await createTestIssuer();
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const env: AppEnv = {
      NODE_ENV: 'development',
      PORT: 0,
      DATABASE_URL: database.appUrl,
      IAM_BASE_URL: new URL(issuer.issuer).origin,
      iamIssuer: issuer.issuer,
      IAM_API_AUDIENCE: issuer.audience,
      IAM_WEB_CLIENT_ID: clientId,
      IAM_DISPLAY_NAME: 'loomtiq',
      AUTH_REDIRECT_URI: `${webOrigin}/auth/callback`,
      AUTH_POST_LOGOUT_REDIRECT_URI: `${webOrigin}/`,
      AUTH_WEB_ORIGIN: webOrigin,
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
    };
    app = await NestFactory.create(
      AppModule.register(env, { access: { verifier, resolver, identity } }),
      { logger: false },
    );
    applyApiVersionPrefix(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The api did not bind a TCP port.');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /auth/context', () => {
    it('answers a corporate user with the first branch, its company and its year', async () => {
      const [first] = branches();
      const year = await seedYear(home(), first.companyId);
      const user = await makeUser('CO-1', [{ level: 'corporate' }]);

      const context = await contextOf(await user.token());

      const company = home().companies.find((item) => item.id === first.companyId);
      expect(context).toEqual({
        company: { id: first.companyId, code: company?.code, name: company?.name },
        division: null,
        branch: { id: first.id, code: first.code, name: first.name },
        financialYear: {
          id: year.id,
          label: year.label,
          startsOn: year.startsOn,
          endsOn: year.endsOn,
          state: 'open',
        },
        businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        employee: { code: 'CO-1', name: 'Name of CO-1' },
        lastSignInAt: null,
      });
    });

    it('answers a regional user with the division of the branch', async () => {
      const [first] = branches();
      const { division } = await seedDivisions(first.companyId, first.id);
      const user = await makeUser('RO-1', [{ level: 'unit', unitId: division }]);

      const context = await contextOf(await user.token());

      expect(context.branch?.id).toBe(first.id);
      expect(context.division).toEqual({ id: division, code: 'DIV-N', name: 'North Division' });
      expect(context.company?.id).toBe(first.companyId);
    });

    it('answers a branch user for their branch, with the year of its company', async () => {
      const [first, second] = branches();
      const user = await makeUser('BR-1', [{ level: 'branch', branchId: second.id }]);
      const bearer = await user.token();

      const before = await contextOf(bearer);
      expect(before.branch?.id).toBe(second.id);
      expect(before.company?.id).toBe(second.companyId);
      expect(before.financialYear).toBeNull();

      // The year belongs to the branch's company, which a branch scope reaches.
      await seedYear(home(), second.companyId);
      await seedYear(home(), first.companyId);
      const after = await contextOf(bearer);
      expect(after.financialYear?.state).toBe('open');
      expect(after.financialYear?.label).toBe(`FY${String(new Date().getUTCFullYear()).slice(2)}`);
    });

    it('says a year is closed once every period of it is closed', async () => {
      const [first] = branches();
      const year = await seedYear(home(), first.companyId);
      await sql('update periods.fiscal_period set status = $2 where fiscal_year_id = $1', [
        year.id,
        'closed',
      ]);
      const user = await makeUser('CO-2', [{ level: 'corporate' }]);

      const context = await contextOf(await user.token());

      expect(context.financialYear).toMatchObject({ id: year.id, state: 'closed' });
    });

    it('gives the sign-in before this one, as an instant', async () => {
      const user = await makeUser('CO-3', [{ level: 'corporate' }]);
      await sql(
        `update access.app_user set last_sign_in_at = $2, previous_sign_in_at = $3 where id = $1`,
        [user.id, '2026-11-22T09:00:00Z', '2026-11-20T08:30:00Z'],
      );

      const context = await contextOf(await user.token());

      expect(context.lastSignInAt).toBe('2026-11-20T08:30:00.000Z');
    });

    it('ACC-FA01 TC1 gives the business date of the branch, not the UTC date', async () => {
      const [first] = branches();
      // At any moment one of these two zones is on another calendar day than UTC.
      const now = new Date();
      const zone = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'].find(
        (candidate) => plainDateIn(candidate, now) !== plainDateIn(null, now),
      );
      if (!zone) {
        throw new Error('one of the two zones differs from UTC at any moment');
      }
      await setZone(first.id, zone);
      const user = await makeUser('CO-12', [{ level: 'corporate' }]);

      const context = await contextOf(await user.token(), first.id);

      expect(context.businessDate).toBe(plainDateIn(zone, now));
      expect(context.businessDate).not.toBe(plainDateIn(null, now));
    });

    it('ACC-FA01 TC2 gives a null business date when the user has no branch', async () => {
      const [first] = branches();
      const { empty } = await seedDivisions(first.companyId, first.id);
      const user = await makeUser('RO-5', [{ level: 'unit', unitId: empty }]);

      const context = await contextOf(await user.token());

      expect(context.branch).toBeNull();
      expect(context.businessDate).toBeNull();
    });

    it('is refused without a sign-in', async () => {
      const response = await fetch(`${baseUrl}/auth/context`);
      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toMatchObject({ code: 'AUTH-001' });
    });

    it('shows no branch for a user whose scope reaches none', async () => {
      const [first] = branches();
      const { empty } = await seedDivisions(first.companyId, first.id);
      const user = await makeUser('RO-2', [{ level: 'unit', unitId: empty }]);
      const bearer = await user.token();

      const context = await contextOf(bearer);

      expect(context.branch).toBeNull();
      expect(context.company).toBeNull();
      expect(context.financialYear).toBeNull();
      expect(context.employee.code).toBe('RO-2');
      expect(await activeBranchOf(bearer)).toBeNull();
    });

    it('lists each branch with the division above it', async () => {
      const [first] = branches();
      const { division } = await seedDivisions(first.companyId, first.id);
      const user = await makeUser('RO-3', [{ level: 'unit', unitId: division }]);

      const reply = await call('GET', '/auth/branches', await user.token());

      expect(reply.status).toBe(200);
      const listed = (reply.body.data as unknown[]).map((row) => authorisedBranchSchema.parse(row));
      expect(listed.map((row) => [row.id, row.division])).toEqual([
        [first.id, { id: division, name: 'North Division' }],
      ]);
    });

    it('lets a user with no branch read their state and ask for a branch', async () => {
      const [first] = branches();
      const { empty } = await seedDivisions(first.companyId, first.id);
      const user = await makeUser('RO-4', [{ level: 'unit', unitId: empty }]);
      const bearer = await user.token();

      const before = await call('GET', '/auth/branch-access', bearer);
      expect(before.status).toBe(200);
      expect(branchAccessSchema.parse(before.body.data).state).toBe('never-assigned');

      const blank = await call('POST', '/auth/branch-access/requests', bearer, {
        body: { branchText: ' ' },
      });
      expect(blank.status).toBe(400);
      expect(blank.body).toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'branchText', message: 'access.branchAccess.error.branchRequired' }],
      });

      const sent = await call('POST', '/auth/branch-access/requests', bearer, {
        body: { branchText: 'Riverside plant', note: 'Joined on 16/11/2026.' },
      });
      expect(sent.status).toBe(200);
      const state = branchAccessSchema.parse(sent.body.data);
      expect(state.state).toBe('waiting');
      expect(state.request?.branchText).toBe('Riverside plant');
    });
  });

  describe('the X-Loomtiq-Branch header', () => {
    it('refuses a branch outside the user scope with AUTH-006', async () => {
      const [first, second] = branches();
      const user = await makeUser('BR-2', [{ level: 'branch', branchId: first.id }]);
      const bearer = await user.token();

      const refused = await call('GET', '/auth/menu', bearer, { branch: second.id });

      expect(refused.status).toBe(403);
      expect(refused.body).toMatchObject({ code: 'AUTH-006' });
      expect((await call('GET', '/auth/context', bearer, { branch: second.id })).status).toBe(403);
    });

    it('refuses a branch of another tenant, even for a corporate user', async () => {
      const foreign = away().branches[0];
      if (!foreign) {
        throw new Error('the second tenant needs a branch');
      }
      const user = await makeUser('CO-4', [{ level: 'corporate' }]);

      const refused = await call('GET', '/auth/menu', await user.token(), { branch: foreign.id });

      expect(refused.status).toBe(403);
      expect(refused.body).toMatchObject({ code: 'AUTH-006' });
    });

    it('refuses a value that is not a branch id', async () => {
      const user = await makeUser('CO-5', [{ level: 'corporate' }]);
      const bearer = await user.token();
      for (const value of ['not-a-uuid', '0', 'null']) {
        const refused = await call('GET', '/auth/menu', bearer, { branch: value });
        expect(refused.status).toBe(403);
        expect(refused.body).toMatchObject({ code: 'AUTH-006' });
      }
    });

    it('treats an empty header as no header', async () => {
      const [first] = branches();
      const user = await makeUser('CO-6', [{ level: 'corporate' }]);

      expect(await activeBranchOf(await user.token(), '')).toBe(first.id);
    });

    it('refuses any branch for a user who has none in scope', async () => {
      const [first] = branches();
      const { empty } = await seedDivisions(first.companyId, first.id);
      const user = await makeUser('RO-3', [{ level: 'unit', unitId: empty }]);

      const refused = await call('GET', '/auth/menu', await user.token(), { branch: first.id });

      expect(refused.status).toBe(403);
      expect(refused.body).toMatchObject({ code: 'AUTH-006' });
    });

    it('keeps two tabs on different branches apart, each in its own row-level security', async () => {
      const [first, second] = branches();
      const user = await makeUser('BR-3', [
        { level: 'branch', branchId: first.id },
        { level: 'branch', branchId: second.id },
      ]);
      const bearer = await user.token();
      const before = await storedFocus(user.id);

      // Eight requests in flight at once, alternating between the two tabs.
      const tabs = [first.id, second.id];
      const replies = await Promise.all(
        Array.from({ length: 8 }, async (_, index) => {
          const tab = tabs[index % 2] as string;
          const [seen, context, active] = await Promise.all([
            visibleBranches(bearer, tab),
            contextOf(bearer, tab),
            activeBranchOf(bearer, tab),
          ]);
          return { tab, seen, context, active };
        }),
      );

      for (const reply of replies) {
        expect(reply.seen).toEqual([reply.tab]);
        expect(reply.context.branch?.id).toBe(reply.tab);
        expect(reply.active).toBe(reply.tab);
      }
      // Recording the last branch used is bookkeeping: the user's version does not move.
      expect((await storedFocus(user.id)).version).toBe(before.version);
    });

    it('lets a corporate user work in either branch from two tabs', async () => {
      const [first, second] = branches();
      const user = await makeUser('CO-7', [{ level: 'corporate' }]);
      const bearer = await user.token();

      const [a, b] = await Promise.all([contextOf(bearer, first.id), contextOf(bearer, second.id)]);

      expect(a.branch?.id).toBe(first.id);
      expect(b.branch?.id).toBe(second.id);
      expect(a.company?.id).toBe(first.companyId);
      expect(b.company?.id).toBe(second.companyId);
    });
  });

  describe('the default branch when there is no header (base-structure-plan 2.5.2)', () => {
    it('1. reuses the last branch used, ahead of the configured default', async () => {
      const [first, second] = branches();
      const user = await makeUser('CO-8', [{ level: 'corporate' }], {
        defaultBranchId: first.id,
      });
      const bearer = await user.token();
      expect(await activeBranchOf(bearer)).toBe(first.id);

      // A request for the second branch makes it the last used.
      expect(await activeBranchOf(bearer, second.id)).toBe(second.id);
      expect((await storedFocus(user.id)).active_branch_id).toBe(second.id);

      expect(await activeBranchOf(bearer)).toBe(second.id);
    });

    it('2. uses the configured default when no branch was used yet', async () => {
      const [, second] = branches();
      const user = await makeUser('CO-9', [{ level: 'corporate' }], {
        defaultBranchId: second.id,
      });

      expect(await activeBranchOf(await user.token())).toBe(second.id);
    });

    it('2. ignores a configured default outside the scope', async () => {
      const [first, second] = branches();
      const user = await makeUser('BR-4', [{ level: 'branch', branchId: first.id }], {
        defaultBranchId: second.id,
      });

      expect(await activeBranchOf(await user.token())).toBe(first.id);
    });

    it('3. takes the next authorised branch when there is neither', async () => {
      const [first] = branches();
      const user = await makeUser('CO-10', [{ level: 'corporate' }]);

      expect(await activeBranchOf(await user.token())).toBe(first.id);
    });

    it('3. moves on when the last branch used has left the scope', async () => {
      const [first, second] = branches();
      const user = await makeUser('BR-5', [
        { level: 'branch', branchId: first.id },
        { level: 'branch', branchId: second.id },
      ]);
      const bearer = await user.token();
      expect(await activeBranchOf(bearer, second.id)).toBe(second.id);
      await sql(`delete from access.scope_assignment where user_id = $1 and branch_id = $2`, [
        user.id,
        second.id,
      ]);

      expect(await activeBranchOf(bearer)).toBe(first.id);
    });

    it('4. leaves no branch when none is authorised', async () => {
      const [first] = branches();
      const { empty } = await seedDivisions(first.companyId, first.id);
      const user = await makeUser('RO-4', [{ level: 'unit', unitId: empty }]);

      expect(await activeBranchOf(await user.token())).toBeNull();
    });
  });

  describe('POST /auth/active-branch (deprecated)', () => {
    it('still switches the branch, and a later request without a header follows it', async () => {
      const [first, second] = branches();
      const user = await makeUser('CO-11', [{ level: 'corporate' }]);
      const bearer = await user.token();
      expect(await activeBranchOf(bearer)).toBe(first.id);

      const switched = await call('POST', '/auth/active-branch', bearer, {
        body: { branchId: second.id },
      });

      expect(switched.status).toBe(201);
      expect(switched.body).toMatchObject({ activeBranchId: second.id });
      expect(await activeBranchOf(bearer)).toBe(second.id);
    });

    it('still refuses a branch outside the scope', async () => {
      const [first, second] = branches();
      const user = await makeUser('BR-6', [{ level: 'branch', branchId: first.id }]);

      const refused = await call('POST', '/auth/active-branch', await user.token(), {
        body: { branchId: second.id },
      });

      expect(refused.status).toBe(403);
      expect(refused.body).toMatchObject({ code: 'AUTH-006' });
    });
  });
});
