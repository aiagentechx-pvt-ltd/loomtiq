import { AuthError } from '@loomtiq/auth';
import { WriteError } from '@loomtiq/write';
import type { EmployeeData, ExitPolicy } from '@loomtiq/contracts';
import {
  approveSeparation,
  cancelAccessRequest,
  fulfilAccessRequest,
  listEmployees,
  listOpenAccessRequests,
  readEmployeeByCode,
  readEmploymentEvents,
  recordSeparation,
  requestAccess,
  setEmployeeStatus,
  settleFnf,
  updateSeparation,
} from '../../application';
import { adminAttempt, withFailingAudit } from './admin.sql-escape';
import { caller, database, deps, hire, scoped, seedOrg, where } from './support';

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

const APPROVE_ACCESS = 'workforce.access-request.approve';

const draft = {
  lastWorkingDay: '2026-11-15',
  reason: 'resigned',
  remarks: 'Moving cities.',
  fnfApplicable: true,
};

function separationOf(data: EmployeeData) {
  if (!data.separation) {
    throw new Error('the employee has no separation');
  }
  return data.separation;
}

async function events(employeeId: string) {
  return scoped(where().head, (tx) => readEmploymentEvents(tx, { employeeId }));
}

describe('separation and settlement under the manual policy', () => {
  beforeEach(seedOrg);

  it('records, edits a draft, approves and settles, and leaves the status alone', async () => {
    const created = await hire();
    const place = where();
    const admin = deps(place.head);

    const recorded = await recordSeparation(admin, created.code, draft);
    expect(separationOf(recorded.data)).toMatchObject({
      lastWorkingDay: '2026-11-15',
      reason: 'resigned',
      remarks: 'Moving cities.',
      state: 'draft',
      approvedBy: null,
      approvedAt: null,
      fnfStatus: 'pending',
      fnfSettledOn: null,
      fnfReference: null,
      version: 1,
    });
    const twice = await rejection(() => recordSeparation(admin, created.code, draft));
    expect(failureOf(twice).message).toBe('A separation is already recorded for this employee.');

    const edited = await updateSeparation(admin, created.code, {
      ...draft,
      reason: 'retired',
      fnfApplicable: false,
      version: 1,
    });
    expect(separationOf(edited.data)).toMatchObject({
      reason: 'retired',
      fnfStatus: 'not_applicable',
      version: 2,
    });

    const early = await rejection(() =>
      settleFnf(admin, created.code, { settledOn: '2026-12-01', reference: 'FNF-1', version: 2 }),
    );
    expect(failureOf(early).message).toBe('Approve the separation before recording settlement.');

    const approved = await approveSeparation(admin, created.code, { version: 2 });
    expect(approved.data.status).toBe('active');
    expect(separationOf(approved.data)).toMatchObject({
      state: 'approved',
      approvedBy: place.head.email,
      version: 3,
    });
    expect(separationOf(approved.data).approvedAt).not.toBeNull();
    expect(await events(created.id)).toHaveLength(0);

    const locked = await rejection(() =>
      updateSeparation(admin, created.code, { ...draft, version: 3 }),
    );
    expect(failureOf(locked).message).toBe('An approved separation cannot be changed.');
    const settledNotApplicable = await rejection(() =>
      settleFnf(admin, created.code, { settledOn: '2026-12-01', reference: 'FNF-1', version: 3 }),
    );
    expect(failureOf(settledNotApplicable).message).toBe(
      'There is no settlement waiting to be recorded.',
    );
  });

  it('settles an applicable FNF and still leaves the status alone', async () => {
    const created = await hire();
    const admin = deps(where().head);
    await recordSeparation(admin, created.code, draft);
    await approveSeparation(admin, created.code, { version: 1 });
    const settled = await settleFnf(admin, created.code, {
      settledOn: '2026-12-01',
      reference: ' FNF-2026-77 ',
      version: 2,
    });
    expect(settled.data.status).toBe('active');
    expect(separationOf(settled.data)).toMatchObject({
      fnfStatus: 'settled',
      fnfSettledOn: '2026-12-01',
      fnfReference: 'FNF-2026-77',
      state: 'approved',
    });
    expect(await events(created.id)).toHaveLength(0);
    const again = await rejection(() =>
      settleFnf(admin, created.code, { settledOn: '2026-12-02', reference: 'X', version: 3 }),
    );
    expect(failureOf(again).message).toBe('There is no settlement waiting to be recorded.');
  });

  it('keeps an approved separation and a settled FNF fixed in the database too', async () => {
    const created = await hire();
    const admin = deps(where().head);
    await recordSeparation(admin, created.code, draft);
    await approveSeparation(admin, created.code, { version: 1 });
    await settleFnf(admin, created.code, { settledOn: '2026-12-01', reference: 'F', version: 2 });
    const reopen = await adminAttempt(
      database.adminUrl,
      `update workforce.separation set state = 'draft', approved_by = null, approved_at = null where employee_id = '${created.id}'`,
    );
    expect(reopen).toContain('an approved separation cannot be changed');
    const unsettle = await adminAttempt(
      database.adminUrl,
      `update workforce.separation set fnf_status = 'pending', fnf_settled_on = null, fnf_reference = null where employee_id = '${created.id}'`,
    );
    expect(unsettle).toContain('only moves from pending to settled');
    const reference = await adminAttempt(
      database.adminUrl,
      `update workforce.separation set fnf_reference = 'CHANGED' where employee_id = '${created.id}'`,
    );
    expect(reference).toContain('a settled settlement cannot be changed');
    const removal = await adminAttempt(
      database.adminUrl,
      `delete from workforce.separation where employee_id = '${created.id}'`,
    );
    expect(removal).toContain('workforce rows are never deleted');
  });

  it('checks the separation permissions', async () => {
    const created = await hire();
    const place = where();
    const viewer = deps(place.head, { granted: ['workforce.separation.view', 'workforce.employee.view'] });
    expect(await rejection(() => recordSeparation(viewer, created.code, draft))).toBeInstanceOf(
      AuthError,
    );
    const saver = deps(place.head, { granted: ['workforce.separation.save'] });
    await recordSeparation(saver, created.code, draft);
    expect(
      await rejection(() => approveSeparation(saver, created.code, { version: 1 })),
    ).toBeInstanceOf(AuthError);
  });
});

describe('the exit policy', () => {
  beforeEach(seedOrg);

  async function flow(policy: ExitPolicy) {
    const created = await hire({ exitPolicy: policy });
    const admin = deps(where().head, { exitPolicy: policy });
    await recordSeparation(admin, created.code, draft);
    const approved = await approveSeparation(admin, created.code, { version: 1 });
    const settled = await settleFnf(admin, created.code, {
      settledOn: '2026-12-01',
      reference: 'FNF-1',
      version: 2,
    });
    return { created, approved: approved.data, settled: settled.data };
  }

  it('on_separation_approved makes the employee inactive when the separation is approved', async () => {
    const { created, approved, settled } = await flow('on_separation_approved');
    expect(approved).toMatchObject({
      status: 'inactive',
      statusReason: 'separation_approved',
      statusEffectiveOn: '2026-11-15',
      exitPolicy: 'on_separation_approved',
    });
    expect(settled.status).toBe('inactive');
    const rows = await events(created.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      fromStatus: 'active',
      toStatus: 'inactive',
      trigger: 'policy_on_separation_approved',
      effectiveOn: '2026-11-15',
      processedAt: null,
    });
  });

  it('on_fnf_settled makes the employee inactive when settlement is recorded', async () => {
    const { created, approved, settled } = await flow('on_fnf_settled');
    expect(approved.status).toBe('active');
    expect(settled).toMatchObject({
      status: 'inactive',
      statusReason: 'fnf_settled',
      statusEffectiveOn: '2026-12-01',
    });
    const rows = await events(created.id);
    expect(rows.map((row) => row.trigger)).toEqual(['policy_on_fnf_settled']);
  });

  it('manual never changes the status', async () => {
    const { created, approved, settled } = await flow('manual');
    expect(approved.status).toBe('active');
    expect(settled.status).toBe('active');
    expect(await events(created.id)).toHaveLength(0);
  });

  it('does not write a second event for an employee who is already inactive', async () => {
    const created = await hire({ exitPolicy: 'on_separation_approved' });
    const admin = deps(where().head, { exitPolicy: 'on_separation_approved' });
    await setEmployeeStatus(admin, created.code, {
      status: 'inactive',
      reason: 'Absent',
      effectiveOn: '2026-11-10',
      version: 1,
    });
    await recordSeparation(admin, created.code, draft);
    await approveSeparation(admin, created.code, { version: 1 });
    const rows = await events(created.id);
    expect(rows.map((row) => row.trigger)).toEqual(['admin']);
  });

  it('commits the approval, the status and the event together, or none of them', async () => {
    const created = await hire({ exitPolicy: 'on_separation_approved' });
    const admin = deps(where().head, { exitPolicy: 'on_separation_approved' });
    await recordSeparation(admin, created.code, draft);
    await withFailingAudit(database.adminUrl, 'employment_event', async () => {
      const failed = await rejection(() => approveSeparation(admin, created.code, { version: 1 }));
      expect(mentions(failed, 'forced failure after the write')).toBe(true);
    });
    const after = await readEmployeeByCode(caller(where().head), created.code);
    expect(after?.status).toBe('active');
    expect(after?.separation).toMatchObject({ state: 'draft', approvedAt: null, version: 1 });
    expect(await events(created.id)).toHaveLength(0);

    await approveSeparation(admin, created.code, { version: 1 });
    expect((await readEmployeeByCode(caller(where().head), created.code))?.status).toBe('inactive');
    expect(await events(created.id)).toHaveLength(1);
  });
});

describe('ERP access requests', () => {
  beforeEach(seedOrg);

  it('requests access, refuses a second open request, and lists it for the access module', async () => {
    const created = await hire();
    const place = where();
    const requested = await requestAccess(deps(place.head), created.code, {
      note: ' Plant manager. Riverside plant. ',
    });
    expect(requested.data.accessRequest).toMatchObject({
      state: 'open',
      requestedBy: place.head.email,
      note: 'Plant manager. Riverside plant.',
      version: 1,
    });
    const second = await rejection(() =>
      requestAccess(deps(place.head), created.code, { note: 'Again' }),
    );
    expect(failureOf(second).message).toBe('Access has already been requested for this employee.');

    const open = await listOpenAccessRequests(caller(place.head));
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      employeeCode: created.code,
      employeeName: 'Priya Nair',
      employeeStatus: 'active',
      note: 'Plant manager. Riverside plant.',
    });

    const flagged = await listEmployees(caller(place.head), { accessRequested: 'true' });
    expect(flagged.rows.map((row) => row.code)).toEqual([created.code]);
    const unflagged = await listEmployees(caller(place.head), { accessRequested: 'false' });
    expect(unflagged.rows).toEqual([]);
  });

  it('fulfils a request once, with the version the access module read', async () => {
    const created = await hire();
    const place = where();
    await requestAccess(deps(place.head), created.code, { note: 'Branch user' });
    const [request] = await listOpenAccessRequests(caller(place.head));
    if (!request) {
      throw new Error('the request is missing');
    }
    const done = await fulfilAccessRequest(
      deps(place.head, { granted: [APPROVE_ACCESS] }),
      request.id,
      {
        version: request.version,
      },
    );
    expect(done.data).toMatchObject({ state: 'fulfilled', version: 2 });
    expect(await listOpenAccessRequests(caller(place.head))).toEqual([]);
    const again = await rejection(() =>
      fulfilAccessRequest(deps(place.head, { granted: [APPROVE_ACCESS] }), request.id, {
        version: 1,
      }),
    );
    expect(failureOf(again).code).toBe('WRITE-003');
    const read = await readEmployeeByCode(caller(place.head), created.code);
    expect(read?.accessRequest?.state).toBe('fulfilled');
    const fresh = await requestAccess(deps(place.head), created.code, { note: 'Another role' });
    expect(fresh.data.accessRequest?.state).toBe('open');
  });

  it('cancels an open request, and does not give an inactive employee access', async () => {
    const created = await hire();
    const place = where();
    const requested = await requestAccess(deps(place.head), created.code, { note: 'Branch user' });
    const cancelled = await cancelAccessRequest(deps(place.head), created.code, {
      version: requested.data.accessRequest?.version ?? 0,
    });
    expect(cancelled.data.accessRequest?.state).toBe('cancelled');
    expect(await listOpenAccessRequests(caller(place.head))).toEqual([]);

    await requestAccess(deps(place.head), created.code, { note: 'Branch user again' });
    const [open] = await listOpenAccessRequests(caller(place.head));
    await setEmployeeStatus(deps(place.head), created.code, {
      status: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-11-15',
      version: 1,
    });
    const refused = await rejection(() =>
      fulfilAccessRequest(deps(place.head, { granted: [APPROVE_ACCESS] }), open?.id ?? '', {
        version: open?.version ?? 1,
      }),
    );
    expect(failureOf(refused).message).toBe('An inactive employee cannot be given access.');
    const inactive = await rejection(() =>
      requestAccess(deps(place.head), created.code, { note: 'More' }),
    );
    expect(failureOf(inactive).message).toBe('An inactive employee cannot be given access.');
  });
});
