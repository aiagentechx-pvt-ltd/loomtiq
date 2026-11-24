import { listRecordHistory } from '@loomtiq/audit';
import { AuthError } from '@loomtiq/auth';
import { ownEmploymentSource } from '@loomtiq/contracts';
import { WriteError } from '@loomtiq/write';
import {
  createEmployee,
  findEmployeeSummaryByCode,
  findEmployeeSummaryById,
  isEmployeeActive,
  listEmployees,
  markEmploymentEventProcessed,
  readEmployeeByCode,
  readEmploymentEvents,
  setEmployeeStatus,
  updateEmployee,
} from '../../application';
import { adminAttempt, withFailingAudit } from './admin.sql-escape';
import { away, caller, database, deps, hire, home, scoped, seedOrg, where } from './support';

function failureOf(error: unknown): WriteError {
  if (error instanceof WriteError) {
    return error;
  }
  throw error;
}

async function rejection(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to fail');
}

function mentions(error: unknown, text: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const record = current as { message?: unknown; cause?: unknown };
    if (typeof record.message === 'string' && record.message.includes(text)) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

describe('employee master', () => {
  beforeEach(seedOrg);

  it('creates an employee stored as typed, active, with a history row', async () => {
    const place = where();
    const created = await hire({ code: 'E-104382' });
    expect(created).toMatchObject({
      code: 'E-104382',
      fullName: 'Priya Nair',
      designation: 'Plant manager',
      dateOfJoining: '2024-04-01',
      workEmail: 'priya@example.com',
      mobile: '+91 98765 43210',
      companyId: place.company.id,
      homeBranchId: place.branch.id,
      status: 'active',
      statusReason: null,
      statusEffectiveOn: null,
      source: ownEmploymentSource,
      externalRef: null,
      separation: null,
      accessRequest: null,
      exitPolicy: 'manual',
      version: 1,
    });
    const history = await scoped(place.head, (tx) =>
      listRecordHistory(tx, { module: 'workforce', entity: 'employee', entityId: created.id, limit: 50 }, [
        place.branch.id,
      ]),
    );
    expect(
      history.items.some((item) => item.fieldName === 'code' && item.after === 'E-104382'),
    ).toBe(true);
  });

  it('keeps a code unique ignoring case, per tenant, and optional fields optional', async () => {
    await hire({ code: 'abc-1' });
    const place = where();
    const again = await rejection(() =>
      createEmployee(deps(place.head), {
        code: 'ABC-1',
        fullName: 'Someone Else',
        designation: 'Clerk',
        dateOfJoining: '2025-01-01',
        workEmail: '',
        mobile: '',
        companyId: place.company.id,
        homeBranchId: place.branch.id,
      }),
    );
    expect(failureOf(again).fields).toEqual([{ field: 'code', message: 'Already exists' }]);

    const other = away();
    const otherCompany = other.companies[0];
    const otherBranch = other.branches.find((item) => item.companyId === otherCompany?.id);
    if (!otherCompany || !otherBranch) {
      throw new Error('the fixture needs a second tenant company');
    }
    const elsewhere = await createEmployee(deps(other.users.corporate), {
      code: 'ABC-1',
      fullName: 'Same Code',
      designation: 'Clerk',
      dateOfJoining: '2025-01-01',
      workEmail: '',
      mobile: '',
      companyId: otherCompany.id,
      homeBranchId: otherBranch.id,
    });
    expect(elsewhere.data).toMatchObject({ code: 'ABC-1', workEmail: null, mobile: null });
  });

  it('refuses a company or branch it cannot read, and a branch of another company', async () => {
    const place = where();
    const other = away();
    const otherBranch = other.branches[0];
    const second = home().companies[1];
    const secondBranch = home().branches.find((item) => item.companyId === second?.id);
    if (!otherBranch || !second || !secondBranch) {
      throw new Error('the fixture needs two companies');
    }
    const body = {
      code: 'E1',
      fullName: 'A B',
      designation: 'Clerk',
      dateOfJoining: '2025-01-01',
      workEmail: '',
      mobile: '',
      companyId: place.company.id,
      homeBranchId: place.branch.id,
    };
    const foreignBranch = await rejection(() =>
      createEmployee(deps(place.head), { ...body, homeBranchId: otherBranch.id }),
    );
    expect(failureOf(foreignBranch).fields).toEqual([
      { field: 'homeBranchId', message: 'Choose a home branch.' },
    ]);
    const mismatched = await rejection(() =>
      createEmployee(deps(place.head), { ...body, homeBranchId: secondBranch.id }),
    );
    expect(failureOf(mismatched).fields).toEqual([
      { field: 'homeBranchId', message: 'The home branch does not belong to this company.' },
    ]);
    const foreignCompany = await rejection(() =>
      createEmployee(deps(place.head), { ...body, companyId: other.companies[0]?.id }),
    );
    expect(failureOf(foreignCompany).fields).toEqual([
      { field: 'companyId', message: 'Choose a company.' },
    ]);
    const noCompany = await rejection(() =>
      createEmployee(deps(place.head), { ...body, companyId: undefined }),
    );
    expect(failureOf(noCompany).fields).toEqual([
      { field: 'companyId', message: 'Company is required.' },
    ]);
  });

  it('checks the permission', async () => {
    const place = where();
    const error = await rejection(() =>
      createEmployee(deps(place.head, { granted: ['workforce.employee.view'] }), {
        code: 'E2',
        fullName: 'A B',
        designation: 'Clerk',
        dateOfJoining: '2025-01-01',
        companyId: place.company.id,
        homeBranchId: place.branch.id,
      }),
    );
    expect(error).toBeInstanceOf(AuthError);
  });

  it('never changes a code and never deletes an employee: the database refuses both', async () => {
    const created = await hire();
    const code = await adminAttempt(
      database.adminUrl,
      `update workforce.employee set code = 'CHANGED' where id = '${created.id}'`,
    );
    expect(code).toContain('the employee code never changes');
    const removal = await adminAttempt(
      database.adminUrl,
      `delete from workforce.employee where id = '${created.id}'`,
    );
    expect(removal).toContain('workforce rows are never deleted');
  });

  it('updates the profile under the version, and reports a stale save', async () => {
    const created = await hire();
    const place = where();
    const body = {
      fullName: 'Priya N. Nair',
      designation: 'Senior plant manager',
      dateOfJoining: '2024-04-01',
      workEmail: '',
      mobile: '',
      companyId: place.company.id,
      homeBranchId: place.branch.id,
      version: created.version,
    };
    const saved = await updateEmployee(deps(place.head), created.code, body);
    expect(saved.data).toMatchObject({
      code: created.code,
      fullName: 'Priya N. Nair',
      designation: 'Senior plant manager',
      workEmail: null,
      version: 2,
    });
    const stale = await rejection(() => updateEmployee(deps(place.head), created.code, body));
    expect(failureOf(stale).code).toBe('WRITE-003');
  });
});

describe('status', () => {
  beforeEach(seedOrg);

  const change = (
    code: string,
    version: number,
    status: 'active' | 'inactive',
    reason = 'Left',
  ) => ({
    status,
    reason,
    effectiveOn: '2026-11-15',
    version,
  });

  it('makes an employee inactive and active again, one outbox row each', async () => {
    const created = await hire();
    const place = where();
    const inactive = await setEmployeeStatus(
      deps(place.head),
      created.code,
      change(created.code, created.version, 'inactive'),
    );
    expect(inactive.data).toMatchObject({
      status: 'inactive',
      statusReason: 'Left',
      statusEffectiveOn: '2026-11-15',
      version: 2,
    });
    expect(await scoped(place.head, (tx) => isEmployeeActive(tx, { code: created.code }))).toBe(
      false,
    );
    const active = await setEmployeeStatus(
      deps(place.head),
      created.code,
      change(created.code, inactive.data.version, 'active', 'Rehired'),
    );
    expect(active.data).toMatchObject({ status: 'active', statusReason: 'Rehired', version: 3 });
    expect(await scoped(place.head, (tx) => isEmployeeActive(tx, { id: created.id }))).toBe(true);

    const events = await scoped(place.head, (tx) =>
      readEmploymentEvents(tx, { employeeId: created.id }),
    );
    expect(
      events.map((item) => [item.fromStatus, item.toStatus, item.reason, item.trigger]),
    ).toEqual([
      ['active', 'inactive', 'Left', 'admin'],
      ['inactive', 'active', 'Rehired', 'admin'],
    ]);
    expect(events.every((item) => item.processedAt === null)).toBe(true);
    expect(events[0]?.effectiveOn).toBe('2026-11-15');
  });

  it('requires a reason, refuses the status it already has, and has its own permission', async () => {
    const created = await hire();
    const place = where();
    const noReason = await rejection(() =>
      setEmployeeStatus(deps(place.head), created.code, change(created.code, 1, 'inactive', ' ')),
    );
    expect(failureOf(noReason).fields).toEqual([
      { field: 'reason', message: 'Reason is required.' },
    ]);
    const same = await rejection(() =>
      setEmployeeStatus(deps(place.head), created.code, change(created.code, 1, 'active')),
    );
    expect(failureOf(same).fields).toEqual([
      { field: 'status', message: 'The employee is already active.' },
    ]);
    const editor = deps(place.head, { granted: ['workforce.employee.edit', 'workforce.employee.view'] });
    expect(
      await rejection(() =>
        setEmployeeStatus(editor, created.code, change(created.code, 1, 'inactive')),
      ),
    ).toBeInstanceOf(AuthError);
    expect(await scoped(place.head, (tx) => readEmploymentEvents(tx))).toHaveLength(0);
  });

  it('commits the status and the event together, or neither', async () => {
    const created = await hire();
    const place = where();
    await withFailingAudit(database.adminUrl, 'employment_event', async () => {
      const failed = await rejection(() =>
        setEmployeeStatus(
          deps(place.head),
          created.code,
          change(created.code, created.version, 'inactive'),
        ),
      );
      expect(mentions(failed, 'forced failure after the write')).toBe(true);
    });
    const unchanged = await readEmployeeByCode(caller(place.head), created.code);
    expect(unchanged).toMatchObject({ status: 'active', version: 1, statusReason: null });
    expect(await scoped(place.head, (tx) => readEmploymentEvents(tx))).toHaveLength(0);

    await setEmployeeStatus(
      deps(place.head),
      created.code,
      change(created.code, created.version, 'inactive'),
    );
    const after = await readEmployeeByCode(caller(place.head), created.code);
    expect(after?.status).toBe('inactive');
    expect(await scoped(place.head, (tx) => readEmploymentEvents(tx))).toHaveLength(1);
  });
});

describe('employment events', () => {
  beforeEach(seedOrg);

  it('is append-only: processed_at is set once and nothing else changes', async () => {
    const created = await hire();
    const place = where();
    await setEmployeeStatus(deps(place.head), created.code, {
      status: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-11-15',
      version: created.version,
    });
    const [event] = await scoped(place.head, (tx) =>
      readEmploymentEvents(tx, { unprocessedOnly: true }),
    );
    if (!event) {
      throw new Error('the outbox row is missing');
    }
    const reason = await adminAttempt(
      database.adminUrl,
      `update workforce.employment_event set reason = 'edited' where id = '${event.id}'`,
    );
    expect(reason).toContain('employment events are append-only');
    const removal = await adminAttempt(
      database.adminUrl,
      `delete from workforce.employment_event where id = '${event.id}'`,
    );
    expect(removal).toContain('workforce rows are never deleted');

    const done = await markEmploymentEventProcessed(deps(place.head), event.id);
    expect(done.processedAt).not.toBeNull();
    expect(
      await scoped(place.head, (tx) => readEmploymentEvents(tx, { unprocessedOnly: true })),
    ).toEqual([]);
    const again = await rejection(() => markEmploymentEventProcessed(deps(place.head), event.id));
    expect(failureOf(again).code).toBe('WRITE-003');
    const reopened = await adminAttempt(
      database.adminUrl,
      `update workforce.employment_event set processed_at = null where id = '${event.id}'`,
    );
    expect(reopened).toContain('an employment event is processed once');
  });
});

describe('reading', () => {
  beforeEach(seedOrg);

  it('looks an employee up by code (any case) and by id, and hides other tenants', async () => {
    const created = await hire({ code: 'Abc-9' });
    const place = where();
    const byCode = await scoped(place.head, (tx) => findEmployeeSummaryByCode(tx, 'aBC-9'));
    expect(byCode).toEqual({
      id: created.id,
      code: 'Abc-9',
      fullName: 'Priya Nair',
      designation: 'Plant manager',
      workEmail: 'priya@example.com',
      status: 'active',
      companyId: place.company.id,
      homeBranchId: place.branch.id,
    });
    expect(await scoped(place.head, (tx) => findEmployeeSummaryById(tx, created.id))).toEqual(
      byCode,
    );
    expect(
      await scoped(away().users.corporate, (tx) => findEmployeeSummaryByCode(tx, 'abc-9')),
    ).toBe(null);
    expect(await scoped(place.head, (tx) => isEmployeeActive(tx, { code: 'nobody' }))).toBe(false);
  });

  it('lists by status, search and branch scope', async () => {
    const place = where();
    const tenant = home();
    const second = tenant.companies[1];
    const secondBranch = tenant.branches.find((item) => item.companyId === second?.id);
    if (!second || !secondBranch) {
      throw new Error('the fixture needs two companies');
    }
    const a = await hire({ code: '100', fullName: 'Asha Rao' });
    await hire({ code: '200', fullName: 'Bala Iyer' });
    await hire({
      code: '300',
      fullName: 'Chitra Nair',
      place: { company: second, branch: secondBranch, head: place.head },
    });
    await setEmployeeStatus(deps(place.head), a.code, {
      status: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-11-15',
      version: a.version,
    });

    const all = await listEmployees(caller(place.head), {});
    expect(all).toMatchObject({ total: 2, activeCount: 2, inactiveCount: 1 });
    expect(all.rows.map((row) => row.code)).toEqual(['200', '300']);
    const inactive = await listEmployees(caller(place.head), { status: 'inactive' });
    expect(inactive.rows.map((row) => row.code)).toEqual(['100']);
    const searched = await listEmployees(caller(place.head), { search: 'chitra' });
    expect(searched.rows.map((row) => row.code)).toEqual(['300']);
    const byBranch = await listEmployees(caller(place.head), { homeBranchId: secondBranch.id });
    expect(byBranch.rows.map((row) => row.code)).toEqual(['300']);

    const branchUser = tenant.users.branch.find(
      (user) => user.assignment.level === 'branch' && user.assignment.branchId === place.branch.id,
    );
    if (!branchUser) {
      throw new Error('the fixture needs a user for the first branch');
    }
    const narrow = await listEmployees(caller(branchUser), { status: 'active' });
    expect(narrow.rows.map((row) => row.code)).toEqual(['200']);
    expect(await readEmployeeByCode(caller(branchUser), '300')).toBeNull();
    expect(await readEmployeeByCode(caller(branchUser), '200')).not.toBeNull();

    expect(await listEmployees(caller(away().users.corporate), {})).toMatchObject({ total: 0 });
  });

  it('reads the actor labels from the history', async () => {
    const created = await hire();
    const read = await readEmployeeByCode(caller(where().head), created.code);
    expect(read?.createdBy).toBe(where().head.email);
  });
});
