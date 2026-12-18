import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import { z } from 'zod';
import { uuidv7 } from '@loomtiq/db';
import { authorisedBranchSchema, branchAccessSchema } from '@loomtiq/contracts';
import {
  applyOrgSeed,
  countingDatabase,
  countingResolver,
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import { orgScopeResolver } from '@loomtiq/org';
import { orgBranchNameList } from '../branch-context';
import { startHostApi } from './host-support';

const database = useTestDatabase();
const START = '2000-01-01';
const DIVISION_NAME = 'North Division';

type BranchRow = SeededTenant['branches'][number];

describe('PERF-F03 GET /auth/branches reads the branch names together', () => {
  let issuer: TestIssuer;
  let app: INestApplication | undefined;
  let baseUrl: string;
  let resolverCalls: ReturnType<typeof countingResolver>;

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

  async function sql(text: string, values: unknown[] = []): Promise<void> {
    const client = new Client({ connectionString: database.adminUrl });
    await client.connect();
    try {
      await client.query(text, values);
    } finally {
      await client.end();
    }
  }

  async function makeUser(
    tenant: SeededTenant,
    code: string,
    assignment: { level: 'corporate' } | { level: 'unit'; unitId: string },
  ): Promise<string> {
    const id = uuidv7();
    const roleId = uuidv7();
    await sql(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by)
       values ($1, $2, $3, lower($3), $4, $1, $1)`,
      [id, tenant.id, code, `Name of ${code}`],
    );
    await sql(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, $3, $3, $4, $4)`,
      [roleId, tenant.id, `role-${code}`, id],
    );
    await sql(
      `insert into access.scope_assignment
         (id, tenant_id, user_id, role_id, level, unit_id, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, $3, $3)`,
      [
        uuidv7(),
        tenant.id,
        id,
        roleId,
        assignment.level,
        'unitId' in assignment ? assignment.unitId : null,
      ],
    );
    return issuer.issueAccessToken({ id, tenantId: tenant.id, loginId: code });
  }

  /**
   * One unit row, shaped as the unit_shape_chk constraint asks: a company or branch has no code or
   * name, a hidden unit has a parent it stands in for, a shown unit has a code and a name.
   */
  async function addUnit(
    tenant: SeededTenant,
    unit: { id: string; level: string },
    shape: { code: string; name: string } | { defaultFor: string } | null,
  ) {
    await sql(
      `insert into org.unit (id, tenant_id, level, code, name, hidden, active_from, default_for,
         created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
      [
        unit.id,
        tenant.id,
        unit.level,
        shape !== null && 'code' in shape ? shape.code : null,
        shape !== null && 'name' in shape ? shape.name : null,
        shape !== null && 'defaultFor' in shape,
        START,
        shape !== null && 'defaultFor' in shape ? shape.defaultFor : null,
        tenant.users.corporate.id,
      ],
    );
  }

  async function link(
    tenant: SeededTenant,
    child: { id: string; level: string },
    parent: { id: string; level: string },
  ) {
    await sql(
      `insert into org.unit_link (id, tenant_id, child_id, child_level, parent_id, parent_level,
         valid_from, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
      [
        uuidv7(),
        tenant.id,
        child.id,
        child.level,
        parent.id,
        parent.level,
        START,
        tenant.users.corporate.id,
      ],
    );
  }

  /**
   * A division of the company with the hidden levels org keeps below it (region zone, region, zone),
   * and the branches given under the zone. Returns the division.
   */
  async function placeUnderDivision(
    tenant: SeededTenant,
    companyId: string,
    branchIds: readonly string[],
  ): Promise<string> {
    const company = { id: companyId, level: 'company' };
    const division = { id: uuidv7(), level: 'division' };
    await addUnit(tenant, company, null);
    await addUnit(tenant, division, { code: 'DIV-N', name: DIVISION_NAME });
    await link(tenant, division, company);
    let parent = division;
    for (const level of ['region_zone', 'region', 'zone']) {
      const hidden = { id: uuidv7(), level };
      await addUnit(tenant, hidden, { defaultFor: parent.id });
      await link(tenant, hidden, parent);
      parent = hidden;
    }
    for (const branchId of branchIds) {
      const placed = { id: branchId, level: 'branch' };
      await addUnit(tenant, placed, null);
      await link(tenant, placed, parent);
    }
    return division.id;
  }

  /** The two fixture branches and three more of the same company; the last of the five is inactive. */
  async function buildFiveBranches(): Promise<{ branches: BranchRow[]; divisionId: string }> {
    const tenant = home();
    const [first, second] = tenant.branches;
    if (!first || !second) {
      throw new Error('the fixture needs two branches');
    }
    const added: BranchRow[] = [];
    for (const code of ['BR-X3', 'BR-X4', 'BR-X5']) {
      const id = uuidv7();
      await sql(
        `insert into org.branch (id, tenant_id, company_id, code, name, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $6)`,
        [id, tenant.id, first.companyId, code, `Branch ${code}`, tenant.users.corporate.id],
      );
      added.push({ ...first, id, code, name: `Branch ${code}` });
    }
    const inactive = added[2];
    if (!inactive) {
      throw new Error('the five branches were not built');
    }
    await sql('update org.branch set active = false where id = $1', [inactive.id]);
    const divisionId = await placeUnderDivision(tenant, first.companyId, [first.id, second.id]);
    return { branches: [first, second, ...added], divisionId };
  }

  async function getJson(path: string, bearer: string): Promise<Record<string, unknown>> {
    const response = await fetch(`${baseUrl}${path}`, {
      headers: { authorization: `Bearer ${bearer}` },
    });
    if (response.status !== 200) {
      throw new Error(`GET ${path} answered ${response.status}: ${await response.text()}`);
    }
    return response.json();
  }

  async function listBranches(bearer: string) {
    const body = await getJson('/auth/branches', bearer);
    return z.array(authorisedBranchSchema).parse(body.data);
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
  });

  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
    resolverCalls = countingResolver(orgScopeResolver(database.app));
    const started = await startHostApi(database, issuer, resolverCalls.resolver);
    app = started.app;
    baseUrl = started.baseUrl;
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('PERF-F03 TC1 the branch list is unchanged', async () => {
    const { branches, divisionId } = await buildFiveBranches();
    const bearer = await makeUser(home(), 'CO-1', { level: 'corporate' });

    const listed = await listBranches(bearer);

    const offered = branches.filter((branch) => branch.code !== 'BR-X5');
    // This user has no last-used and no configured branch, so no branch is the default (defaultBranchOf).
    const underDivision = new Set(branches.slice(0, 2).map((branch) => branch.id));
    const expected = offered
      .map((branch) => ({
        id: branch.id,
        code: branch.code,
        name: branch.name,
        isDefault: false,
        division: underDivision.has(branch.id) ? { id: divisionId, name: DIVISION_NAME } : null,
      }))
      .sort((left, right) => left.code.localeCompare(right.code));
    expect(listed).toEqual(expected);
  });

  it('PERF-F03 TC2 five branches cost the statements of one', async () => {
    const { branches } = await buildFiveBranches();
    const counting = countingDatabase(database.appUrl, 2);
    try {
      const tenant = home();
      const caller = {
        db: counting.db,
        auth: {
          tenantId: tenant.id,
          userId: tenant.users.corporate.id,
          assignment: { level: 'corporate' as const },
        },
        resolver: orgScopeResolver(counting.db),
      };
      const read = orgBranchNameList();
      const first = branches[0];
      if (!first) {
        throw new Error('the five branches were not built');
      }

      await read(caller, [first.id]);
      const oneBranch = counting.statements();
      counting.reset();
      const names = await read(
        caller,
        branches.map((branch) => branch.id),
      );

      expect(names).toHaveLength(5);
      expect(counting.statements()).toBe(oneBranch);
    } finally {
      await counting.end();
    }
  });

  // The request memo (PERF-T04) is merged, so a counting resolver behind it counts only misses.
  // The statement count is asserted in TC2; this case asserts the resolver calls do not grow with
  // the number of branches.
  it('PERF-F03 TC3 adding branches adds no resolver call', async () => {
    const bearer = await makeUser(home(), 'CO-3', { level: 'corporate' });
    resolverCalls.reset();
    await listBranches(bearer);
    const twoBranches = resolverCalls.calls();

    await buildFiveBranches();
    resolverCalls.reset();
    await listBranches(bearer);

    expect(resolverCalls.calls()).toBe(twoBranches);
  });

  it('PERF-F03 TC4 a user with no branch gets an empty list and the same access state', async () => {
    const tenant = home();
    const company = tenant.companies[0];
    if (!company) {
      throw new Error('the fixture needs a company');
    }
    const emptyDivision = await placeUnderDivision(tenant, company.id, []);
    const bearer = await makeUser(tenant, 'RO-4', { level: 'unit', unitId: emptyDivision });

    expect(await listBranches(bearer)).toEqual([]);

    const access = await getJson('/auth/branch-access', bearer);
    expect(branchAccessSchema.parse(access.data).state).toBe('never-assigned');
  });

  it('PERF-F03 TC5 each tenant lists only its own branches', async () => {
    const homeBearer = await makeUser(home(), 'CO-5', { level: 'corporate' });
    const awayBearer = await makeUser(away(), 'CO-5', { level: 'corporate' });

    const homeIds = (await listBranches(homeBearer)).map((branch) => branch.id).sort();
    const awayIds = (await listBranches(awayBearer)).map((branch) => branch.id).sort();

    expect(homeIds).toEqual(
      home()
        .branches.map((branch) => branch.id)
        .sort(),
    );
    expect(awayIds).toEqual(
      away()
        .branches.map((branch) => branch.id)
        .sort(),
    );
  });
});
