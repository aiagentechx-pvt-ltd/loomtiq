import { eq } from 'drizzle-orm';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  applyOrgSeed,
  countingDatabase,
  defineTenantIsolation,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import type { UnitLevel, UnitParentOptions } from '@loomtiq/contracts';
import {
  branchesUnderAsOf,
  createBranch,
  createCompany,
  createUnit,
  listUnitParentOptions,
  moveBranch,
  moveUnit,
  orgUnitEdit,
  orgUnitSave,
  orgUnitView,
  readUnitDetail,
  readUnitTree,
  setBranchStatus,
  setCompanyStatus,
  setUnitInactive,
  unitPathAsOf,
  type OrgCaller,
  type OrgWriteDeps,
} from '../../index';
import { branchEdit, branchSave, companyEdit, companySave } from '../../domain/permissions';
import { orgScopeResolver } from '../../application/scope-resolver';
import { branch, company, unit, unitLink } from '../../infra/schema';
import { businessToday } from '../../application/unit-sync';
import {
  findLatestLink,
  findUnit,
  insertHiddenUnit,
  insertLink,
  insertUnit,
  setUnitInactiveFrom,
} from '../../infra/unit-repository';
import { runStatements } from './scratch-database.sql-escape';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
catalogue.register([
  orgUnitView,
  orgUnitSave,
  orgUnitEdit,
  branchSave,
  branchEdit,
  companySave,
  companyEdit,
]);

/** Paged parent options: units are active from this date and read on the next one. */
const PAGED_FROM = '2024-04-01';
const PAGED_ON = '2025-01-01';
/** The role's own limit is 15 seconds. A list of about 120 units answers well inside this one. */
const SHORT_STATEMENT_LIMIT_MS = 1_000;
const ANALYZE_UNITS = 'analyze org.unit, org.unit_link';
/**
 * Beyond the scope read, a zone page under a company filter takes 6 statements: 1 for the page
 * (the company filter is scalar subqueries inside it), 1 for the page's units and 4 walking up to
 * the company.
 */
const PAGED_STATEMENTS = 6;

const SAVE = permissionKey(orgUnitSave);
const EDIT = permissionKey(orgUnitEdit);
/** Branch create needs save; branch status and moves need edit. */
const BRANCH_KEYS = [permissionKey(branchSave), permissionKey(branchEdit)];
const EDIT_BRANCH = permissionKey(branchEdit);
const COMPANY_KEYS = [permissionKey(companySave), permissionKey(companyEdit)];

defineTenantIsolation(unitSubject());
defineTenantIsolation(unitLinkSubject());

const site = {
  address: 'Export Processing Zone',
  latitude: 7.17,
  longitude: 79.88,
  timeZone: 'Asia/Kolkata',
  registeredName: 'Demo Textiles (Pvt) Ltd',
  registrationNo: 'PV-100',
  taxNo: 'VAT-100',
  registeredAddress: '1 Harbour Road',
};

/** Today at a branch in Asia/Kolkata, the zone every test branch uses. */
function istToday(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

function shift(date: string, days: number): string {
  const moved = new Date(`${date}T12:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

describe('organisation hierarchy', () => {
  beforeEach(async () => {
    await database.reset();
    await seedCompanies();
  });

  /** The two fixture tenants, each company with its unit. */
  async function seedCompanies(): Promise<void> {
    await applyOrgSeed(database.adminUrl, database.fixture);
    // Companies written before units existed get theirs from the migration backfill.
    for (const tenant of database.fixture.tenants) {
      for (const owner of tenant.companies) {
        await scoped(tenant.users.corporate, (tx) =>
          insertUnit(tx, {
            id: owner.id,
            level: 'company',
            code: null,
            name: null,
            hidden: false,
            activeFrom: '2020-01-01',
            stamp: stampOf(tenant.users.corporate),
          }),
        );
      }
    }
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  async function chain(head: SeededUser, resolver: ScopeResolver, companyId: string, suffix = '') {
    const write = () => deps(head, resolver, [SAVE]);
    const division = await createUnit(write(), {
      level: 'division',
      parentId: companyId,
      code: `PL${suffix}`,
      name: 'Food',
      activeFrom: '2024-04-01',
    });
    const regionZone = await createUnit(write(), {
      level: 'region_zone',
      parentId: division.data.id,
      code: `PW${suffix}`,
      name: 'West',
      activeFrom: '2024-04-01',
    });
    const region = await createUnit(write(), {
      level: 'region',
      parentId: regionZone.data.id,
      code: `MAH${suffix}`,
      name: 'Midlands',
      activeFrom: '2024-04-01',
    });
    const northgate = await createUnit(write(), {
      level: 'zone',
      parentId: region.data.id,
      code: `NTG${suffix}`,
      name: 'Northgate',
      activeFrom: '2024-04-01',
    });
    const riverside = await createUnit(write(), {
      level: 'zone',
      parentId: region.data.id,
      code: `RIV${suffix}`,
      name: 'Riverside',
      activeFrom: '2024-04-01',
    });
    return { division, regionZone, region, northgate, riverside };
  }

  /** A branch through the branch route, placed under a chosen zone. */
  async function newBranch(
    head: SeededUser,
    resolver: ScopeResolver,
    input: {
      companyId: string;
      zoneId?: string;
      code: string;
      name?: string;
      activeFrom?: string;
      address?: string;
    },
  ) {
    const created = await createBranch(deps(head, resolver, BRANCH_KEYS), {
      ...site,
      code: input.code,
      name: input.name ?? `Branch ${input.code}`,
      address: input.address ?? site.address,
      companyId: input.companyId,
      ...(input.zoneId ? { parentUnitId: input.zoneId } : {}),
      ...(input.activeFrom ? { activeFrom: input.activeFrom } : {}),
    });
    return created.data;
  }

  function firstCompany(tenant: SeededTenant): string {
    const owner = tenant.companies[0];
    if (!owner) {
      throw new Error('the fixture needs a company');
    }
    return owner.id;
  }

  it('builds the full path and reads it back as of a date', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const units = await chain(head, resolver, ownerId);
    const eastfield = await newBranch(head, resolver, {
      companyId: ownerId,
      zoneId: units.northgate.data.id,
      code: '1003',
      name: 'Eastfield assembly plant',
      address: 'Gat 214, Patas road, Eastfield',
      activeFrom: '2024-04-01',
    });
    expect(eastfield.companyId).toBe(ownerId);

    const path = await unitPathAsOf(caller(head, resolver), eastfield.id, '2025-01-01');
    expect(path.map((step) => step.level)).toEqual([
      'branch',
      'zone',
      'region',
      'region_zone',
      'division',
      'company',
    ]);
    expect(path.at(-1)?.id).toBe(ownerId);
    expect(
      await branchesUnderAsOf(caller(head, resolver), units.region.data.id, '2025-01-01'),
    ).toEqual([eastfield.id]);
    expect(
      await branchesUnderAsOf(caller(head, resolver), units.riverside.data.id, '2025-01-01'),
    ).toEqual([]);

    const tree = await readUnitTree(caller(head, resolver), { asOf: '2025-01-01' });
    expect(tree.rows.find((item) => item.id === eastfield.id)).toMatchObject({
      code: '1003',
      name: 'Eastfield assembly plant',
      parentId: units.northgate.data.id,
    });
    expect(tree.rows.find((item) => item.id === units.division.data.id)?.parentId).toBe(ownerId);

    const detail = await readUnitDetail(caller(head, resolver), eastfield.id, '2025-01-01');
    expect(detail?.path.map((step) => step.code).slice(1)).toEqual([
      'PL',
      'PW',
      'MAH',
      'NTG',
      '1003',
    ]);
    expect(detail?.address).toBe('Gat 214, Patas road, Eastfield');
    expect(detail?.changes).toEqual([
      expect.objectContaining({
        effectiveOn: '2024-04-01',
        kind: 'created',
        parent: { level: 'zone', code: 'NTG', name: 'Northgate' },
        by: head.email,
      }),
    ]);
  });

  it('keeps companies and branches on their own routes', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const units = await chain(head, resolver, ownerId);
    await expect(
      createUnit(deps(head, resolver, [SAVE]), {
        level: 'branch',
        parentId: units.northgate.data.id,
        code: '9',
        name: 'Sideways',
        activeFrom: '2024-04-01',
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
    const mill = await newBranch(head, resolver, {
      companyId: ownerId,
      zoneId: units.northgate.data.id,
      code: '1003',
      activeFrom: '2024-04-01',
    });
    // The unit route holds only the unit key. The branch key is still required for a branch.
    await expect(
      setUnitInactive(deps(head, resolver, [EDIT]), mill.id, {
        inactiveFrom: istToday(),
        version: 1,
      }),
    ).rejects.toMatchObject({ name: 'AuthError' });
    await expect(
      setUnitInactive(deps(head, resolver, [EDIT]), ownerId, {
        inactiveFrom: istToday(),
        version: 1,
      }),
    ).rejects.toMatchObject({ name: 'AuthError' });
    // A branch code follows the branch rules.
    await expect(
      newBranch(head, resolver, {
        companyId: ownerId,
        zoneId: units.northgate.data.id,
        code: 'bad code',
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
    // A zone that does not belong to the branch's company is refused.
    const other = tenant.companies[1];
    if (!other) {
      throw new Error('the fixture needs two companies');
    }
    await expect(
      newBranch(head, resolver, {
        companyId: other.id,
        zoneId: units.northgate.data.id,
        code: '2002',
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'parentUnitId' }] });
  });

  it('refuses a wrong-level parent, an inactive parent and a hidden parent', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const units = await chain(head, resolver, ownerId);
    await expect(
      createUnit(deps(head, resolver, [SAVE]), {
        level: 'zone',
        parentId: units.division.data.id,
        code: 'Z1',
        name: 'Skipped',
        activeFrom: '2024-04-01',
      }),
    ).rejects.toMatchObject({
      fields: [{ field: 'parentId', message: 'The parent must be one level above.' }],
    });
    await expect(
      createUnit(deps(head, resolver, [SAVE]), {
        level: 'division',
        parentId: units.riverside.data.id,
        code: 'D9',
        name: 'Upside down',
        activeFrom: '2024-04-01',
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'parentId' }] });

    await setUnitInactive(deps(head, resolver, [EDIT]), units.riverside.data.id, {
      inactiveFrom: '2025-01-01',
      version: units.riverside.data.version,
    });
    // A child cannot start under a parent that is inactive from its start date or earlier.
    await expect(
      newBranch(head, resolver, {
        companyId: ownerId,
        zoneId: units.riverside.data.id,
        code: '2001',
        activeFrom: '2025-01-01',
      }),
    ).rejects.toMatchObject({
      fields: [
        { field: 'parentUnitId', message: 'The parent is inactive. Choose an active parent.' },
      ],
    });
    // Before it became inactive the parent is still fine.
    await expect(
      newBranch(head, resolver, {
        companyId: ownerId,
        zoneId: units.riverside.data.id,
        code: '2002',
        activeFrom: '2024-12-31',
      }),
    ).resolves.toBeDefined();
    const hidden = await scoped(head, (tx) => tx.select().from(unit).where(eq(unit.hidden, true)));
    await expect(
      createUnit(deps(head, resolver, [SAVE]), {
        level: 'region_zone',
        parentId: hidden[0]?.id ?? uuidv7(),
        code: 'H1',
        name: 'Hidden parent',
        activeFrom: '2024-04-01',
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'parentId' }] });

    const after = await listUnitParentOptions(caller(head, resolver), {
      level: 'branch',
      asOf: '2025-02-01',
    });
    expect(after.rows.map((row) => row.code)).toEqual(['NTG']);
    expect(after.rows[0]?.path.map((step) => step.code)).toEqual([
      'company-a1',
      'PL',
      'PW',
      'MAH',
    ]);
    const before = await listUnitParentOptions(caller(head, resolver), {
      level: 'branch',
      asOf: '2024-12-31',
    });
    expect(before.rows.map((row) => row.code).sort()).toEqual(['NTG', 'RIV']);
  });

  it('moves a child under an inactive parent only before the parent stops', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const units = await chain(head, resolver, ownerId);
    const mill = await newBranch(head, resolver, {
      companyId: ownerId,
      zoneId: units.northgate.data.id,
      code: '1003',
      activeFrom: '2024-04-01',
    });
    await setUnitInactive(deps(head, resolver, [EDIT]), units.riverside.data.id, {
      inactiveFrom: '2025-06-01',
      version: units.riverside.data.version,
    });
    const unitRow = await scoped(head, (tx) => findUnit(tx, mill.id));
    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: units.riverside.data.id,
        effectiveFrom: '2025-06-01',
        version: unitRow?.version ?? 1,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'parentId' }] });
    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: units.riverside.data.id,
        effectiveFrom: '2025-05-31',
        version: unitRow?.version ?? 1,
      }),
    ).resolves.toBeDefined();
  });

  it('never reuses a code, ignores case, counts inactive units and suggests the next numeric code', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const units = await chain(head, resolver, ownerId);
    for (const code of ['1002', '1005']) {
      await newBranch(head, resolver, {
        companyId: ownerId,
        zoneId: units.riverside.data.id,
        code,
        name: code === '1002' ? 'Lakeside plant' : 'Another',
        activeFrom: '2024-04-01',
      });
    }
    await expect(
      newBranch(head, resolver, {
        companyId: ownerId,
        zoneId: units.riverside.data.id,
        code: '1002',
        name: 'Westbrook packing plant',
        address: 'Survey 88',
        activeFrom: '2024-04-01',
      }),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'code',
          message:
            '1002 is already Lakeside plant. Codes never repeat, inactive units included. Next free code: 1006.',
        },
      ],
    });
    // The branch screen keeps its own short message.
    await expect(
      createBranch(deps(head, resolver, BRANCH_KEYS), {
        ...site,
        code: '1002',
        name: 'Plain',
        companyId: ownerId,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'code', message: 'Already exists' }] });

    const knitting = await createUnit(deps(head, resolver, [SAVE]), {
      level: 'division',
      parentId: ownerId,
      code: 'FD',
      name: 'Knitting',
      activeFrom: '2024-04-01',
    });
    await setUnitInactive(deps(head, resolver, [EDIT]), knitting.data.id, {
      inactiveFrom: '2025-01-01',
      version: knitting.data.version,
    });
    await expect(
      createUnit(deps(head, resolver, [SAVE]), {
        level: 'division',
        parentId: ownerId,
        code: 'fd',
        name: 'Knitting again',
        activeFrom: '2024-04-01',
      }),
    ).rejects.toMatchObject({
      fields: [{ field: 'code', message: expect.stringContaining('fd is already Knitting') }],
    });
    await expect(
      createUnit(deps(head, resolver, [SAVE]), {
        level: 'region_zone',
        parentId: units.division.data.id,
        code: 'PL',
        name: 'Same code, other level',
        activeFrom: '2024-04-01',
      }),
    ).resolves.toBeDefined();
  });

  it('answers a code race with a clean error, not a failed transaction', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const attempts = await Promise.allSettled(
      [1, 2, 3].map(() =>
        createUnit(deps(head, resolver, [SAVE]), {
          level: 'division',
          parentId: ownerId,
          code: 'RACE',
          name: 'Race',
          activeFrom: '2024-04-01',
        }),
      ),
    );
    expect(attempts.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
    for (const item of attempts) {
      if (item.status === 'rejected') {
        expect(item.reason).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'code' }] });
      }
    }
  });

  it('makes a unit inactive from a date, looks past today for children, and reactivates it', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const units = await chain(head, resolver, ownerId);
    const mill = await newBranch(head, resolver, {
      companyId: ownerId,
      zoneId: units.riverside.data.id,
      code: '1004',
      name: 'Southbank filling plant',
      activeFrom: '2024-04-01',
    });
    const today = istToday();
    const granted = [EDIT, ...BRANCH_KEYS, ...COMPANY_KEYS];
    await expect(
      setUnitInactive(deps(head, resolver, [EDIT]), units.riverside.data.id, {
        inactiveFrom: shift(today, 30),
        version: units.riverside.data.version,
      }),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'inactiveFrom',
          message:
            'This unit has active children. Make them inactive from the same date or earlier first.',
        },
      ],
    });

    // A branch or a company is made inactive from today at its business date, through its own command.
    await expect(
      setUnitInactive(deps(head, resolver, granted), mill.id, {
        inactiveFrom: shift(today, 30),
        version: 1,
      }),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'inactiveFrom',
          message: 'A company or branch is made inactive from today. Choose today.',
        },
      ],
    });
    const closed = await setUnitInactive(deps(head, resolver, granted), mill.id, {
      inactiveFrom: today,
      version: 1,
    });
    expect(closed.data).toMatchObject({ inactiveFrom: today });
    const master = await scoped(head, (tx) =>
      tx.select().from(branch).where(eq(branch.id, mill.id)),
    );
    expect(master[0]?.active).toBe(false);

    // The child is inactive from today, so the zone can stop from today but not from an earlier date.
    await expect(
      setUnitInactive(deps(head, resolver, [EDIT]), units.riverside.data.id, {
        inactiveFrom: shift(today, -5),
        version: units.riverside.data.version,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'inactiveFrom' }] });
    const parentClosed = await setUnitInactive(deps(head, resolver, [EDIT]), units.riverside.data.id, {
      inactiveFrom: today,
      version: units.riverside.data.version,
    });
    expect(parentClosed.data.inactiveFrom).toBe(today);
    const listed = async (asOf: string, includeInactive = false) =>
      (await readUnitTree(caller(head, resolver), { asOf, includeInactive })).rows;
    expect((await listed(shift(today, -1))).some((row) => row.id === units.riverside.data.id)).toBe(
      true,
    );
    expect((await listed(today)).some((row) => row.id === units.riverside.data.id)).toBe(false);
    expect((await listed(today, true)).find((row) => row.id === units.riverside.data.id)).toMatchObject({
      active: false,
    });

    // The branch cannot come back while its zone is inactive, by either route.
    await expect(
      setUnitInactive(deps(head, resolver, granted), mill.id, { inactiveFrom: null, version: 1 }),
    ).rejects.toMatchObject({
      fields: [
        { field: 'inactiveFrom', message: 'The parent is inactive. Choose an active parent.' },
      ],
    });
    const stored = await scoped(head, (tx) =>
      tx.select().from(branch).where(eq(branch.id, mill.id)),
    );
    await expect(
      setBranchStatus(deps(head, resolver, BRANCH_KEYS), '1004', {
        active: true,
        version: stored[0]?.version ?? 1,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'inactiveFrom' }] });
    const reopened = await setUnitInactive(deps(head, resolver, [EDIT]), units.riverside.data.id, {
      inactiveFrom: null,
      version: parentClosed.data.version,
    });
    expect(reopened.data.inactiveFrom).toBeNull();
    await setUnitInactive(deps(head, resolver, granted), mill.id, {
      inactiveFrom: null,
      version: 1,
    });
    const detail = await readUnitDetail(caller(head, resolver), mill.id, today);
    expect(detail?.changes.map((change) => change.kind)).toEqual(['active', 'inactive', 'created']);
  });

  it('refuses a branch coming back under an inactive company, looking past the hidden path', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const created = await createCompany(deps(head, resolver, COMPANY_KEYS), {
      code: 'NEWCO',
      name: 'New company',
      registeredName: 'New Co',
      registrationNo: 'R1',
      taxNo: 'T1',
      registeredAddress: 'Street',
    });
    const single = await newBranch(head, resolver, { companyId: created.data.id, code: 'B1' });
    const stored = async () =>
      (await scoped(head, (tx) => tx.select().from(branch).where(eq(branch.id, single.id))))[0];
    const off = await setBranchStatus(deps(head, resolver, BRANCH_KEYS), 'B1', {
      active: false,
      version: single.version,
    });
    const closed = await setCompanyStatus(deps(head, resolver, COMPANY_KEYS), 'NEWCO', {
      active: false,
      version: created.data.version,
    });
    await expect(
      setBranchStatus(deps(head, resolver, BRANCH_KEYS), 'B1', {
        active: true,
        version: off.data.version,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'inactiveFrom' }] });
    expect((await stored())?.active).toBe(false);
    await setCompanyStatus(deps(head, resolver, COMPANY_KEYS), 'NEWCO', {
      active: true,
      version: closed.data.version,
    });
    await expect(
      setBranchStatus(deps(head, resolver, BRANCH_KEYS), 'B1', {
        active: true,
        version: off.data.version,
      }),
    ).resolves.toBeDefined();
  });

  it('does not make a company inactive while a unit under it is live later', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const created = await createCompany(deps(head, resolver, COMPANY_KEYS), {
      code: 'NEWCO',
      name: 'New company',
      registeredName: 'New Co',
      registrationNo: 'R1',
      taxNo: 'T1',
      registeredAddress: 'Street',
    });
    const start = istToday();
    const division = await createUnit(deps(head, resolver, [SAVE]), {
      level: 'division',
      parentId: created.data.id,
      code: 'D1',
      name: 'Division one',
      activeFrom: start,
    });
    // The division stops only far in the future: it is still live after today.
    await setUnitInactive(deps(head, resolver, [EDIT]), division.data.id, {
      inactiveFrom: '2999-01-01',
      version: division.data.version,
    });
    await expect(
      setCompanyStatus(deps(head, resolver, COMPANY_KEYS), 'NEWCO', {
        active: false,
        version: created.data.version,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
    const master = await scoped(head, (tx) =>
      tx.select().from(company).where(eq(company.id, created.data.id)),
    );
    expect(master[0]?.active).toBe(true);
  });

  it('moves a unit with an effective date, keeps earlier paths and records the change and reason', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const units = await chain(head, resolver, ownerId);
    const mill = await newBranch(head, resolver, {
      companyId: ownerId,
      zoneId: units.northgate.data.id,
      code: '1003',
      name: 'Eastfield assembly plant',
      activeFrom: '2024-04-01',
    });
    const before = await unitPathAsOf(caller(head, resolver), mill.id, '2026-03-31');
    const version = (await scoped(head, (tx) => findUnit(tx, mill.id)))?.version ?? 1;

    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: units.northgate.data.id,
        effectiveFrom: '2026-04-01',
        version,
      }),
    ).rejects.toMatchObject({
      fields: [{ field: 'parentId', message: 'Choose a different parent.' }],
    });
    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: units.riverside.data.id,
        effectiveFrom: '2024-04-01',
        version,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'effectiveFrom' }] });

    const moved = await moveUnit(deps(head, resolver, [EDIT]), mill.id, {
      parentId: units.riverside.data.id,
      effectiveFrom: '2026-04-01',
      reason: 'Riverside zone took over the Eastfield route',
      version,
    });
    expect(moved.data.version).toBe(version + 1);

    expect(await unitPathAsOf(caller(head, resolver), mill.id, '2026-03-31')).toEqual(before);
    expect((await unitPathAsOf(caller(head, resolver), mill.id, '2026-04-01'))[1]?.id).toBe(
      units.riverside.data.id,
    );
    expect(
      await branchesUnderAsOf(caller(head, resolver), units.northgate.data.id, '2026-03-31'),
    ).toEqual([mill.id]);
    expect(
      await branchesUnderAsOf(caller(head, resolver), units.northgate.data.id, '2026-04-01'),
    ).toEqual([]);

    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: units.northgate.data.id,
        effectiveFrom: '2027-01-01',
        version,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: units.northgate.data.id,
        effectiveFrom: '2026-04-01',
        version: moved.data.version,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'effectiveFrom' }] });

    const detail = await readUnitDetail(caller(head, resolver), mill.id, '2026-12-01');
    expect(detail?.changes).toEqual([
      expect.objectContaining({
        effectiveOn: '2026-04-01',
        kind: 'moved',
        parent: { level: 'zone', code: 'RIV', name: 'Riverside' },
        previous: { level: 'zone', code: 'NTG', name: 'Northgate' },
        reason: 'Riverside zone took over the Eastfield route',
        by: head.email,
      }),
      expect.objectContaining({ effectiveOn: '2024-04-01', kind: 'created' }),
    ]);
    expect(detail?.parent?.code).toBe('RIV');
  });

  it('refuses a unit move across companies and keeps branch.company_id with the tree', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const [first, second] = tenant.companies;
    if (!first || !second) {
      throw new Error('the fixture needs two companies');
    }
    const units = await chain(head, resolver, first.id);
    const others = await chain(head, resolver, second.id, '2');
    const mill = await newBranch(head, resolver, {
      companyId: first.id,
      zoneId: units.northgate.data.id,
      code: '1003',
      activeFrom: '2024-04-01',
    });
    const millUnit = await scoped(head, (tx) => findUnit(tx, mill.id));
    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: others.northgate.data.id,
        effectiveFrom: '2026-04-01',
        version: millUnit?.version ?? 1,
      }),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'parentId',
          message:
            'This would move the unit to another company. Use Move to another company on the branch.',
        },
      ],
    });
    await expect(
      moveUnit(deps(head, resolver, [EDIT]), first.id, {
        parentId: others.northgate.data.id,
        effectiveFrom: '2026-04-01',
        version: 1,
      }),
    ).rejects.toMatchObject({
      fields: [{ field: 'parentId', message: 'A company has no parent.' }],
    });

    const stored = await scoped(head, (tx) =>
      tx.select().from(branch).where(eq(branch.id, mill.id)),
    );
    const moved = await moveBranch(deps(head, resolver, [EDIT_BRANCH]), '1003', {
      companyId: second.id,
      version: stored[0]?.version ?? 1,
    });
    expect(moved.data.companyId).toBe(second.id);
    const path = await unitPathAsOf(caller(head, resolver), mill.id, '2999-01-01');
    expect(path.map((step) => step.level)).toEqual([
      'branch',
      'zone',
      'region',
      'region_zone',
      'division',
      'company',
    ]);
    expect(path.at(-1)?.id).toBe(second.id);
    expect(path.slice(1, -1).every((step) => step.hidden)).toBe(true);
    const earlier = await unitPathAsOf(caller(head, resolver), mill.id, '2025-01-01');
    expect(earlier.at(-1)?.id).toBe(first.id);
    expect((await scoped(head, (tx) => findLatestLink(tx, mill.id)))?.validTo).toBeNull();
    const detail = await readUnitDetail(caller(head, resolver), mill.id, istToday());
    expect(detail?.changes[0]).toMatchObject({ kind: 'company_moved', effectiveOn: istToday() });
  });

  it('moves again inside the new company after a future move and a company move', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const [first, second] = tenant.companies;
    if (!first || !second) {
      throw new Error('the fixture needs two companies');
    }
    const units = await chain(head, resolver, first.id);
    const others = await chain(head, resolver, second.id, '2');
    const mill = await newBranch(head, resolver, {
      companyId: first.id,
      zoneId: units.northgate.data.id,
      code: '1003',
      activeFrom: '2024-04-01',
    });
    const versionOf = async () => (await scoped(head, (tx) => findUnit(tx, mill.id)))?.version ?? 1;
    // 1. A move recorded for a later date.
    await moveUnit(deps(head, resolver, [EDIT]), mill.id, {
      parentId: units.riverside.data.id,
      effectiveFrom: '2999-01-01',
      version: await versionOf(),
    });
    // 2. A company move today empties that future link.
    const stored = await scoped(head, (tx) =>
      tx.select().from(branch).where(eq(branch.id, mill.id)),
    );
    await moveBranch(deps(head, resolver, [EDIT_BRANCH]), '1003', {
      companyId: second.id,
      version: stored[0]?.version ?? 1,
    });
    // 3. A move inside the new company works: the emptied link is not "the latest".
    const result = await moveUnit(deps(head, resolver, [EDIT]), mill.id, {
      parentId: others.riverside.data.id,
      effectiveFrom: shift(istToday(), 1),
      version: await versionOf(),
    });
    expect(result.data.parentId).toBe(others.riverside.data.id);
    const path = await unitPathAsOf(caller(head, resolver), mill.id, shift(istToday(), 1));
    expect(path[1]?.id).toBe(others.riverside.data.id);
    expect(path.at(-1)?.id).toBe(second.id);
  });

  it('allows a move on the day a branch is created and a unit move after a same-day company move', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const [first, second] = tenant.companies;
    if (!first || !second) {
      throw new Error('the fixture needs two companies');
    }
    const units = await chain(head, resolver, first.id);
    const others = await chain(head, resolver, second.id, '2');
    const today = istToday();
    const mill = await newBranch(head, resolver, {
      companyId: first.id,
      zoneId: units.northgate.data.id,
      code: '1003',
    });
    const versionOf = async () => (await scoped(head, (tx) => findUnit(tx, mill.id)))?.version ?? 1;
    // Created today, so a unit move needs a later date, and it works.
    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: units.riverside.data.id,
        effectiveFrom: today,
        version: await versionOf(),
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'effectiveFrom' }] });
    await moveUnit(deps(head, resolver, [EDIT]), mill.id, {
      parentId: units.riverside.data.id,
      effectiveFrom: shift(today, 1),
      version: await versionOf(),
    });
    // The company move the same day empties the link it replaces and still works.
    const stored = await scoped(head, (tx) =>
      tx.select().from(branch).where(eq(branch.id, mill.id)),
    );
    await moveBranch(deps(head, resolver, [EDIT_BRANCH]), '1003', {
      companyId: second.id,
      version: stored[0]?.version ?? 1,
    });
    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: others.northgate.data.id,
        effectiveFrom: shift(today, 2),
        version: await versionOf(),
      }),
    ).resolves.toBeDefined();
  });

  it('bumps the unit version on a company move so a stale unit move conflicts', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const [first, second] = tenant.companies;
    if (!first || !second) {
      throw new Error('the fixture needs two companies');
    }
    const units = await chain(head, resolver, first.id);
    const mill = await newBranch(head, resolver, {
      companyId: first.id,
      zoneId: units.northgate.data.id,
      code: '1003',
      activeFrom: '2024-04-01',
    });
    const before = (await scoped(head, (tx) => findUnit(tx, mill.id)))?.version ?? 1;
    const stored = await scoped(head, (tx) =>
      tx.select().from(branch).where(eq(branch.id, mill.id)),
    );
    await moveBranch(deps(head, resolver, [EDIT_BRANCH]), '1003', {
      companyId: second.id,
      version: stored[0]?.version ?? 1,
    });
    expect((await scoped(head, (tx) => findUnit(tx, mill.id)))?.version).toBeGreaterThan(before);
    await expect(
      moveUnit(deps(head, resolver, [EDIT]), mill.id, {
        parentId: units.riverside.data.id,
        effectiveFrom: '2999-01-01',
        version: before,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
  });

  it('stamps a branch change with the business date at the branch, not the UTC day', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const units = await chain(head, resolver, ownerId);
    // 19:30 UTC on 21 Nov is 01:00 on 22 Nov in the Asia/Kolkata zone.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-21T19:30:00.000Z'));
    const mill = await newBranch(head, resolver, {
      companyId: ownerId,
      zoneId: units.northgate.data.id,
      code: '1003',
    });
    const created = await scoped(head, (tx) => findUnit(tx, mill.id));
    expect(created?.activeFrom).toBe('2026-11-22');
    const off = await setBranchStatus(deps(head, resolver, BRANCH_KEYS), '1003', {
      active: false,
      version: mill.version,
    });
    const closed = await scoped(head, (tx) => findUnit(tx, mill.id));
    expect(closed?.inactiveFrom).toBe('2026-11-22');
    const detail = await readUnitDetail(caller(head, resolver), mill.id, '2026-11-22');
    expect(detail?.changes.map((change) => [change.kind, change.effectiveOn])).toEqual([
      ['inactive', '2026-11-22'],
      ['created', '2026-11-22'],
    ]);
    expect(off.data.active).toBe(false);
    // A zone above two branches uses the earliest "today" among their time zones.
    const hawaii = await createBranch(deps(head, resolver, BRANCH_KEYS), {
      ...site,
      timeZone: 'Pacific/Honolulu',
      code: '1004',
      name: 'Honolulu',
      companyId: ownerId,
      parentUnitId: units.northgate.data.id,
    });
    expect(await scoped(head, (tx) => businessToday(tx, units.northgate.data.id, new Date()))).toBe(
      '2026-11-21',
    );
    expect(await scoped(head, (tx) => businessToday(tx, mill.id, new Date()))).toBe('2026-11-22');
    expect(hawaii.data.timeZone).toBe('Pacific/Honolulu');
    expect(await scoped(head, (tx) => businessToday(tx, units.riverside.data.id, new Date()))).toBe(
      '2026-11-21',
    );
  });

  it('refuses a company or branch that starts after today and shows future units in the tree', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const ownerId = firstCompany(tenant);
    const units = await chain(head, resolver, ownerId);
    await expect(
      newBranch(head, resolver, {
        companyId: ownerId,
        zoneId: units.northgate.data.id,
        code: '1003',
        activeFrom: shift(istToday(), 3),
      }),
    ).rejects.toMatchObject({
      fields: [{ field: 'activeFrom', message: 'A company or branch cannot start after today.' }],
    });
    const later = await createUnit(deps(head, resolver, [SAVE]), {
      level: 'division',
      parentId: ownerId,
      code: 'NEXT',
      name: 'Starts next year',
      activeFrom: '2999-04-01',
    });
    const tree = await readUnitTree(caller(head, resolver), { asOf: istToday() });
    expect(tree.rows.find((row) => row.id === later.data.id)).toMatchObject({
      activeFrom: '2999-04-01',
      active: false,
      parentId: ownerId,
    });
  });

  it('keeps one hidden default path when two branches are created together', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const created = await createCompany(deps(head, resolver, COMPANY_KEYS), {
      code: 'NEWCO',
      name: 'New company',
      registeredName: 'New Co',
      registrationNo: 'R1',
      taxNo: 'T1',
      registeredAddress: 'Street',
    });
    const both = await Promise.all(
      ['B1', 'B2', 'B3'].map((code) =>
        newBranch(head, resolver, { companyId: created.data.id, code }),
      ),
    );
    for (const item of both) {
      const path = await unitPathAsOf(caller(head, resolver), item.id, '2999-01-01');
      expect(path).toHaveLength(6);
      expect(path.at(-1)?.id).toBe(created.data.id);
    }
    const hidden = await scoped(head, (tx) => tx.select().from(unit).where(eq(unit.hidden, true)));
    const own = hidden.filter((row) => row.tenantId === tenant.id);
    expect(own.filter((row) => row.level === 'zone')).toHaveLength(1);
    expect(own).toHaveLength(4);
  });

  it('keeps a unit and a default path for every company and branch the write path creates', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const created = await createCompany(deps(head, resolver, COMPANY_KEYS), {
      code: 'NEWCO',
      name: 'New company',
      registeredName: 'New Co',
      registrationNo: 'R1',
      taxNo: 'T1',
      registeredAddress: 'Street',
    });
    expect((await scoped(head, (tx) => findUnit(tx, created.data.id)))?.level).toBe('company');
    const first = await newBranch(head, resolver, { companyId: created.data.id, code: 'B1' });
    const second = await newBranch(head, resolver, { companyId: created.data.id, code: 'B2' });
    for (const branchId of [first.id, second.id]) {
      const path = await unitPathAsOf(caller(head, resolver), branchId, '2999-01-01');
      expect(path).toHaveLength(6);
      expect(path.at(-1)?.id).toBe(created.data.id);
    }

    const seeded = tenant.branches[0];
    if (!seeded) {
      throw new Error('the fixture needs a branch');
    }
    expect(await scoped(head, (tx) => findUnit(tx, seeded.id))).toBeNull();
    const row = await scoped(head, (tx) =>
      tx.select().from(branch).where(eq(branch.id, seeded.id)),
    );
    const off = await setBranchStatus(deps(head, resolver, BRANCH_KEYS), seeded.code, {
      active: false,
      version: row[0]?.version ?? 1,
    });
    expect((await scoped(head, (tx) => findUnit(tx, seeded.id)))?.inactiveFrom).not.toBeNull();
    await setBranchStatus(deps(head, resolver, BRANCH_KEYS), seeded.code, {
      active: true,
      version: off.data.version,
    });
    expect((await scoped(head, (tx) => findUnit(tx, seeded.id)))?.inactiveFrom).toBeNull();

    await createUnit(deps(head, resolver, [SAVE]), {
      level: 'division',
      parentId: created.data.id,
      code: 'D1',
      name: 'Division one',
      activeFrom: istToday(),
    });
    await setBranchStatus(deps(head, resolver, BRANCH_KEYS), 'B1', {
      active: false,
      version: first.version,
    });
    await setBranchStatus(deps(head, resolver, BRANCH_KEYS), 'B2', {
      active: false,
      version: second.version,
    });
    await expect(
      setCompanyStatus(deps(head, resolver, COMPANY_KEYS), 'NEWCO', {
        active: false,
        version: created.data.version,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
  });

  it('allows only a corporate assignment', async () => {
    const tenant = home();
    const resolver = orgScopeResolver(database.app);
    const companyUser = tenant.users.company[0];
    if (!companyUser) {
      throw new Error('the fixture needs a company user');
    }
    await expect(readUnitTree(caller(companyUser, resolver), {})).rejects.toMatchObject({
      name: 'AuthError',
    });
    await expect(
      createUnit(deps(companyUser, resolver, [SAVE]), {
        level: 'division',
        parentId: firstCompany(tenant),
        code: 'X',
        name: 'X',
        activeFrom: '2024-04-01',
      }),
    ).rejects.toMatchObject({ name: 'AuthError' });
  });

  it('never shows or uses another tenant unit', async () => {
    const tenant = home();
    const other = away();
    const resolver = orgScopeResolver(database.app);
    const foreign = await createUnit(deps(other.users.corporate, resolver, [SAVE]), {
      level: 'division',
      parentId: firstCompany(other),
      code: 'SECRET',
      name: 'Hidden from North',
      activeFrom: '2024-04-01',
    });
    const tree = await readUnitTree(caller(tenant.users.corporate, resolver), {});
    expect(tree.rows.some((row) => row.id === foreign.data.id)).toBe(false);
    await expect(
      createUnit(deps(tenant.users.corporate, resolver, [SAVE]), {
        level: 'region_zone',
        parentId: foreign.data.id,
        code: 'X',
        name: 'Cross tenant',
        activeFrom: '2024-04-01',
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'parentId' }] });
    await expect(
      createUnit(deps(tenant.users.corporate, resolver, [SAVE]), {
        level: 'division',
        parentId: firstCompany(tenant),
        code: 'SECRET',
        name: 'Mine',
        activeFrom: '2024-04-01',
      }),
    ).resolves.toBeDefined();
    expect(
      await readUnitDetail(caller(tenant.users.corporate, resolver), foreign.data.id, undefined),
    ).toBeNull();
  });

  /** A division, a region zone and a region under a company, all active from `PAGED_FROM`. */
  async function addRegion(head: SeededUser, companyId: string, tag: string): Promise<string> {
    const stamp = stampOf(head);
    return scoped(head, async (tx) => {
      let parent: { id: string; level: UnitLevel } = { id: companyId, level: 'company' };
      for (const level of ['division', 'region_zone', 'region'] as const) {
        const id = uuidv7();
        await insertUnit(tx, {
          id,
          level,
          code: `${level}-${tag}`,
          name: `${level} ${tag}`,
          hidden: false,
          activeFrom: PAGED_FROM,
          stamp,
        });
        await insertLink(tx, {
          id: uuidv7(),
          childId: id,
          childLevel: level,
          parentId: parent.id,
          parentLevel: parent.level,
          validFrom: PAGED_FROM,
          stamp,
        });
        parent = { id, level };
      }
      return parent.id;
    });
  }

  /** Zones under a region, one per code, each active from `PAGED_FROM`. Returns their ids. */
  async function addZones(
    head: SeededUser,
    regionId: string,
    zones: readonly { code: string; name?: string }[],
  ): Promise<string[]> {
    const stamp = stampOf(head);
    return scoped(head, async (tx) => {
      const ids: string[] = [];
      for (const zone of zones) {
        const id = uuidv7();
        await insertUnit(tx, {
          id,
          level: 'zone',
          code: zone.code,
          name: zone.name ?? `Zone ${zone.code}`,
          hidden: false,
          activeFrom: PAGED_FROM,
          stamp,
        });
        await insertLink(tx, {
          id: uuidv7(),
          childId: id,
          childLevel: 'zone',
          parentId: regionId,
          parentLevel: 'region',
          validFrom: PAGED_FROM,
          stamp,
        });
        ids.push(id);
      }
      return ids;
    });
  }

  /** Every page of the options, following the token until it is null. */
  async function readAllPages(
    head: SeededUser,
    query: Record<string, unknown>,
  ): Promise<UnitParentOptions[]> {
    const pages: UnitParentOptions[] = [];
    let pageToken: string | undefined;
    do {
      const page = await listUnitParentOptions(caller(head, orgScopeResolver(database.app)), {
        level: 'branch',
        asOf: PAGED_ON,
        ...query,
        ...(pageToken === undefined ? {} : { pageToken }),
      });
      pages.push(page);
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken !== undefined);
    return pages;
  }

  function zoneCodes(count: number, start = 1, step = 1): { code: string }[] {
    return Array.from({ length: count }, (_, index) => {
      const number = String(start + index * step).padStart(3, '0');
      // Mixed case: the order is by lower-case code.
      return { code: index % 2 === 0 ? `Z${number}` : `z${number}` };
    });
  }

  it('PICK-06 TC1 parents come in pages with a cursor', async () => {
    const head = home().users.corporate;
    const regionId = await addRegion(head, firstCompany(home()), 'a');
    await addZones(head, regionId, zoneCodes(120));
    const pages = await readAllPages(head, { pageSize: 50 });
    expect(pages.map((page) => page.rows.length)).toEqual([50, 50, 20]);
    expect(pages.map((page) => page.nextPageToken === null)).toEqual([false, false, true]);
    const codes = pages.flatMap((page) => page.rows.map((row) => row.code));
    expect(new Set(codes).size).toBe(120);
    expect(codes.map((code) => code.toLowerCase())).toEqual(
      zoneCodes(120).map((zone) => zone.code.toLowerCase()),
    );
  });

  it('PICK-06 TC2 inactive, not yet started and hidden units are not listed', async () => {
    const head = home().users.corporate;
    const regionId = await addRegion(head, firstCompany(home()), 'a');
    const [open, stopped, later] = await addZones(head, regionId, [
      { code: 'OPEN' },
      { code: 'STOPPED' },
      { code: 'LATER' },
    ]);
    const stamp = stampOf(head);
    await scoped(head, async (tx) => {
      await setUnitInactiveFrom(tx, { id: stopped ?? '', version: 1 }, '2024-12-31', stamp);
      await tx
        .update(unit)
        .set({ activeFrom: '2025-06-01' })
        .where(eq(unit.id, later ?? ''));
      const hiddenId = uuidv7();
      await insertHiddenUnit(tx, {
        id: hiddenId,
        level: 'zone',
        parentId: regionId,
        activeFrom: PAGED_FROM,
        stamp,
      });
      await insertLink(tx, {
        id: uuidv7(),
        childId: hiddenId,
        childLevel: 'zone',
        parentId: regionId,
        parentLevel: 'region',
        validFrom: PAGED_FROM,
        stamp,
      });
    });
    const [page] = await readAllPages(head, {});
    expect(page?.rows.map((row) => row.id)).toEqual([open]);
  });

  it('PICK-06 TC3 search matches code or name in any case, with % and _ as themselves', async () => {
    const head = home().users.corporate;
    const regionId = await addRegion(head, firstCompany(home()), 'a');
    await addZones(head, regionId, [
      { code: 'AB%1', name: 'Percent place' },
      { code: 'AB_2', name: 'Underscore place' },
      { code: 'ABX3', name: 'Plain Alpha place' },
    ]);
    const codesFor = async (search: string) =>
      (await readAllPages(head, { search })).flatMap((page) => page.rows.map((row) => row.code));
    expect(await codesFor('%')).toEqual(['AB%1']);
    expect(await codesFor('_')).toEqual(['AB_2']);
    expect([...(await codesFor('ab'))].sort()).toEqual(['AB%1', 'AB_2', 'ABX3'].sort());
    expect(await codesFor('ALPHA')).toEqual(['ABX3']);
    expect(await codesFor('underscore PLACE')).toEqual(['AB_2']);
    expect(await codesFor('nothing like this')).toEqual([]);
  });

  it('PICK-06 TC4 the company filter is part of the query, so no page is short', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const [companyA, companyB] = tenant.companies;
    if (!companyA || !companyB) {
      throw new Error('the fixture needs two companies');
    }
    const regionA = await addRegion(head, companyA.id, 'a');
    const regionB = await addRegion(head, companyB.id, 'b');
    await addZones(head, regionA, zoneCodes(60, 1, 2));
    await addZones(head, regionB, zoneCodes(60, 2, 2));
    const pages = await readAllPages(head, { companyId: companyA.id, pageSize: 50 });
    expect(pages.map((page) => page.rows.length)).toEqual([50, 10]);
    for (const row of pages.flatMap((page) => page.rows)) {
      expect(row.path[0]?.id).toBe(companyA.id);
    }
    const everyone = await readAllPages(head, { pageSize: 50 });
    expect(everyone.map((page) => page.rows.length)).toEqual([50, 50, 20]);
  });

  it.each([
    { statistics: 'not taken since the rows were written', prepare: () => Promise.resolve() },
    {
      statistics: 'taken while the tables were empty',
      prepare: async () => {
        await database.reset();
        await runStatements(database.adminUrl, [ANALYZE_UNITS]);
        await seedCompanies();
      },
    },
    {
      statistics: 'taken when only another tenant had zones',
      prepare: async () => {
        const head = away().users.corporate;
        // Many more zones than this tenant gets, so the statistics know only the other tenant.
        await addZones(head, await addRegion(head, firstCompany(away()), 'c'), zoneCodes(600));
        await runStatements(database.adminUrl, [ANALYZE_UNITS]);
      },
    },
  ])(
    '#1179 TC1 the company filter lists its zones, each statement within a second, with statistics $statistics',
    async ({ prepare }) => {
      await prepare();
      const tenant = home();
      const head = tenant.users.corporate;
      const [companyA, companyB] = tenant.companies;
      if (!companyA || !companyB) {
        throw new Error('the fixture needs two companies');
      }
      await addZones(head, await addRegion(head, companyA.id, 'a'), zoneCodes(60, 1, 2));
      await addZones(head, await addRegion(head, companyB.id, 'b'), zoneCodes(60, 2, 2));
      const limitedUrl = new URL(database.appUrl);
      limitedUrl.searchParams.set('statement_timeout', String(SHORT_STATEMENT_LIMIT_MS));
      const limited = countingDatabase(limitedUrl.toString(), 1);
      try {
        const page = await listUnitParentOptions(
          { db: limited.db, auth: authOf(head), resolver: orgScopeResolver(limited.db) },
          { level: 'branch', asOf: PAGED_ON, companyId: companyA.id, pageSize: 100 },
        );
        expect(page.rows.map((row) => row.code)).toEqual(
          zoneCodes(60, 1, 2).map((zone) => zone.code),
        );
      } finally {
        await limited.end();
      }
    },
  );

  it('PICK-06 TC5 each path equals the one unitPathAsOf returns, hidden levels skipped', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const companyId = firstCompany(tenant);
    const stamp = stampOf(head);
    const regionId = await addRegion(head, companyId, 'a');
    const [shown] = await addZones(head, regionId, [{ code: 'SHOWN' }]);
    // A zone under a region that sits under a hidden region zone.
    const hiddenZoneId = await scoped(head, async (tx) => {
      const division = uuidv7();
      await insertUnit(tx, {
        id: division,
        level: 'division',
        code: 'DIV-H',
        name: 'Division H',
        hidden: false,
        activeFrom: PAGED_FROM,
        stamp,
      });
      const links: { id: string; level: UnitLevel; parent: string; parentLevel: UnitLevel }[] = [
        { id: division, level: 'division', parent: companyId, parentLevel: 'company' },
      ];
      let parent = { id: division, level: 'division' as UnitLevel };
      for (const level of ['region_zone', 'region'] as const) {
        const id = uuidv7();
        if (level === 'region_zone') {
          await insertHiddenUnit(tx, {
            id,
            level,
            parentId: parent.id,
            activeFrom: PAGED_FROM,
            stamp,
          });
        } else {
          await insertUnit(tx, {
            id,
            level,
            code: 'REG-H',
            name: 'Region H',
            hidden: false,
            activeFrom: PAGED_FROM,
            stamp,
          });
        }
        links.push({ id, level, parent: parent.id, parentLevel: parent.level });
        parent = { id, level };
      }
      const zone = uuidv7();
      await insertUnit(tx, {
        id: zone,
        level: 'zone',
        code: 'DEEP',
        name: 'Deep zone',
        hidden: false,
        activeFrom: PAGED_FROM,
        stamp,
      });
      links.push({ id: zone, level: 'zone', parent: parent.id, parentLevel: parent.level });
      for (const link of links) {
        await insertLink(tx, {
          id: uuidv7(),
          childId: link.id,
          childLevel: link.level,
          parentId: link.parent,
          parentLevel: link.parentLevel,
          validFrom: PAGED_FROM,
          stamp,
        });
      }
      return zone;
    });
    const rows = (await readAllPages(head, {})).flatMap((page) => page.rows);
    expect(rows.map((row) => row.id).sort()).toEqual([shown ?? '', hiddenZoneId].sort());
    for (const row of rows) {
      const full = await unitPathAsOf(caller(head, resolver), row.id, PAGED_ON);
      expect(full.some((node) => node.hidden)).toBe(row.id === hiddenZoneId);
      const expected = full
        .filter((node) => !node.hidden)
        .slice(1)
        .reverse()
        .map((node) => ({ id: node.id, level: node.level, code: node.code, name: node.name }));
      expect(row.path).toEqual(expected);
    }
  });

  it('PICK-06 TC6 the statement count does not depend on the page size', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const regionId = await addRegion(head, firstCompany(tenant), 'a');
    await addZones(head, regionId, zoneCodes(60));
    const counting = countingDatabase(database.appUrl, 2);
    try {
      const resolver = orgScopeResolver(counting.db);
      const countingCaller = { db: counting.db, auth: authOf(head), resolver };
      const statementsFor = async (pageSize: number) => {
        counting.reset();
        const page = await listUnitParentOptions(countingCaller, {
          level: 'branch',
          asOf: PAGED_ON,
          companyId: firstCompany(tenant),
          pageSize,
        });
        expect(page.rows).toHaveLength(pageSize);
        return counting.statements();
      };
      counting.reset();
      await withScopedTransaction(counting.db, authOf(head), resolver, () => Promise.resolve());
      const scopeRead = counting.statements();
      const small = await statementsFor(10);
      const large = await statementsFor(50);
      expect(small).toBe(large);
      expect(large - scopeRead).toBe(PAGED_STATEMENTS);
    } finally {
      await counting.end();
    }
  });

  it('PICK-06 TC7 a bad page token is refused, naming pageToken', async () => {
    const head = home().users.corporate;
    const resolver = orgScopeResolver(database.app);
    const tokens = [
      '',
      'not-a-token',
      Buffer.from(JSON.stringify({ lowerCode: 'a', unitId: 'abc' })).toString('base64url'),
      Buffer.from(JSON.stringify({ lowerCode: 'a\0b', unitId: uuidv7() })).toString('base64url'),
    ];
    for (const pageToken of tokens) {
      await expect(
        listUnitParentOptions(caller(head, resolver), { level: 'branch', pageToken }),
      ).rejects.toMatchObject({ fields: [{ field: 'pageToken' }] });
    }
  });

  it('PICK-06 TC7 any other query that does not fit is WRITE-001 with its field', async () => {
    const head = home().users.corporate;
    const resolver = orgScopeResolver(database.app);
    const refused: [Record<string, unknown>, string][] = [
      [{ search: ' ' }, 'search'],
      [{ search: 'a\0b' }, 'search'],
      [{ search: 'a'.repeat(101) }, 'search'],
      [{ pageSize: 0 }, 'pageSize'],
      [{ pageSize: 501 }, 'pageSize'],
      [{ pageSize: 'abc' }, 'pageSize'],
      [{ companyId: 'abc' }, 'companyId'],
      [{ level: 'company' }, 'level'],
    ];
    for (const [query, field] of refused) {
      await expect(
        listUnitParentOptions(caller(head, resolver), { level: 'branch', ...query }),
      ).rejects.toMatchObject({ fields: [{ field }] });
    }
  });

  it('PICK-06 TC8 a company user cannot read parent options', async () => {
    const tenant = home();
    const companyUser = tenant.users.company[0];
    if (!companyUser) {
      throw new Error('the fixture needs a company user');
    }
    await expect(
      listUnitParentOptions(caller(companyUser, orgScopeResolver(database.app)), {
        level: 'branch',
      }),
    ).rejects.toMatchObject({ name: 'AuthError' });
  });

  it('PICK-06 TC4 a company of another tenant gives no parents', async () => {
    const head = home().users.corporate;
    const regionId = await addRegion(head, firstCompany(home()), 'a');
    await addZones(head, regionId, zoneCodes(5));
    const foreignCompany = away().companies[0];
    if (!foreignCompany) {
      throw new Error('the fixture needs a company in the second tenant');
    }
    const pages = await readAllPages(head, { companyId: foreignCompany.id });
    expect(pages.flatMap((page) => page.rows)).toEqual([]);
  });
});

function scoped<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, authOf(user), orgScopeResolver(database.app), run);
}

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

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

function caller(user: SeededUser, resolver: ScopeResolver): OrgCaller {
  return { db: database.app, auth: authOf(user), resolver };
}

function deps(user: SeededUser, resolver: ScopeResolver, granted: readonly string[]): OrgWriteDeps {
  return {
    db: database.app,
    catalogue,
    resolver,
    auth: authOf(user),
    granted: new Set(granted),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

function stampOf(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
}

function unitSubject(): TenantIsolationSubject {
  return {
    name: 'org.unit',
    schema: 'org',
    table: 'unit',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const id = uuidv7();
      await insertUnit(tx, {
        id,
        level: 'division',
        code: 'ISO',
        name: 'Isolation',
        hidden: false,
        activeFrom: '2024-04-01',
        stamp: stampOf(tenant.users.corporate),
      });
      return id;
    },
    readById: async (tx, id) => (await findUnit(tx, id)) ?? undefined,
    updateById: async (tx, id) => {
      const rows = await tx
        .update(unit)
        .set({ name: 'Touched' })
        .where(eq(unit.id, id))
        .returning({ id: unit.id });
      return rows.length;
    },
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(unit).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        level: 'division',
        code: 'FOREIGN',
        name: 'Foreign',
        activeFrom: '2024-04-01',
      });
    },
  };
}

function unitLinkSubject(): TenantIsolationSubject {
  return {
    name: 'org.unit_link',
    schema: 'org',
    table: 'unit_link',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const stamp = stampOf(tenant.users.corporate);
      const parent = uuidv7();
      const child = uuidv7();
      await insertUnit(tx, {
        id: parent,
        level: 'company',
        code: null,
        name: null,
        hidden: false,
        activeFrom: '2024-04-01',
        stamp,
      });
      await insertUnit(tx, {
        id: child,
        level: 'division',
        code: 'LNK',
        name: 'Link',
        hidden: false,
        activeFrom: '2024-04-01',
        stamp,
      });
      const id = uuidv7();
      await insertLink(tx, {
        id,
        childId: child,
        childLevel: 'division',
        parentId: parent,
        parentLevel: 'company',
        validFrom: '2024-04-01',
        stamp,
      });
      return id;
    },
    readById: async (tx, id) => (await tx.select().from(unitLink).where(eq(unitLink.id, id)))[0],
    updateById: async (tx, id) => {
      const rows = await tx
        .update(unitLink)
        .set({ validTo: '2030-01-01' })
        .where(eq(unitLink.id, id))
        .returning({ id: unitLink.id });
      return rows.length;
    },
    insertForeign: async (tx, actor, victim) => {
      const stamp = stampOf(actor.users.corporate);
      const parent = uuidv7();
      const child = uuidv7();
      await insertUnit(tx, {
        id: parent,
        level: 'company',
        code: null,
        name: null,
        hidden: false,
        activeFrom: '2024-04-01',
        stamp,
      });
      await insertUnit(tx, {
        id: child,
        level: 'division',
        code: 'FLK',
        name: 'Foreign link',
        hidden: false,
        activeFrom: '2024-04-01',
        stamp,
      });
      await tx.insert(unitLink).values({
        id: uuidv7(),
        ...stampInsert({ ...stamp, tenantId: victim.id }),
        childId: child,
        childLevel: 'division',
        parentId: parent,
        parentLevel: 'company',
        validFrom: '2024-04-01',
      });
    },
  };
}
