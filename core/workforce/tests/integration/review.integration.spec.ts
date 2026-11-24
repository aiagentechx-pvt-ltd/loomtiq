import { WriteError } from '@loomtiq/write';
import type { EmployeeData, ExitPolicy } from '@loomtiq/contracts';
import {
  approveSeparation,
  fulfilAccessRequest,
  listOpenAccessRequests,
  readEmployeeByCode,
  readEmploymentEvents,
  recordSeparation,
  requestAccess,
  setEmployeeStatus,
  settleFnf,
  updateEmployee,
} from '../../application';
import { redactConflict } from '../../api/guards';
import { adminAttempt } from './admin.sql-escape';
import { caller, database, deps, hire, home, scoped, seedOrg, where } from './support';

const draft = {
  lastWorkingDay: '2026-11-15',
  reason: 'resigned',
  remarks: '',
  fnfApplicable: true,
};

async function rejection(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to fail');
}

function writeFailure(error: unknown): WriteError {
  if (error instanceof WriteError) {
    return error;
  }
  throw error;
}

function separationOf(data: EmployeeData) {
  if (!data.separation) {
    throw new Error('the employee has no separation');
  }
  return data.separation;
}

describe('rehire', () => {
  beforeEach(seedOrg);

  async function rehireSequence(policy: ExitPolicy) {
    const created = await hire({ exitPolicy: policy });
    const admin = deps(where().head, { exitPolicy: policy });
    await recordSeparation(admin, created.code, draft);
    const approved = await approveSeparation(admin, created.code, { version: 1 });
    const old = separationOf(approved.data);
    if (policy === 'on_separation_approved') {
      expect(approved.data.status).toBe('inactive');
    } else {
      await setEmployeeStatus(admin, created.code, {
        status: 'inactive',
        reason: 'Absent',
        effectiveOn: '2026-11-16',
        version: approved.data.version,
      });
    }
    const exited = await readEmployeeByCode(caller(where().head), created.code);
    const rehired = await setEmployeeStatus(admin, created.code, {
      status: 'active',
      reason: 'Rehired',
      effectiveOn: '2026-12-01',
      version: exited?.version ?? 0,
    });
    return { created, admin, old, rehired: rehired.data };
  }

  it.each(['on_separation_approved', 'on_fnf_settled'] as const)(
    'supersedes the separation, and settling it later never changes the status (%s)',
    async (policy) => {
      const { created, admin, old, rehired } = await rehireSequence(policy);
      expect(rehired.status).toBe('active');
      expect(rehired.separation).toBeNull();
      const before = (
        await scoped(where().head, (tx) => readEmploymentEvents(tx, { employeeId: created.id }))
      ).length;

      const settled = await settleFnf(admin, created.code, {
        settledOn: '2026-12-05',
        reference: 'FNF-OLD',
        // The rehire superseded it, which bumped its version once.
        version: old.version + 1,
        separationId: old.id,
      });
      expect(settled.data.status).toBe('active');
      expect(
        (await scoped(where().head, (tx) => readEmploymentEvents(tx, { employeeId: created.id })))
          .length,
      ).toBe(before);
      const read = await readEmployeeByCode(caller(where().head), created.code);
      expect(read?.status).toBe('active');
    },
  );

  it('allows a new separation after a rehire, and it acts on the status', async () => {
    const { created, admin } = await rehireSequence('on_separation_approved');
    const second = await recordSeparation(admin, created.code, {
      ...draft,
      lastWorkingDay: '2027-03-31',
    });
    expect(separationOf(second.data)).toMatchObject({ state: 'draft', version: 1 });
    const approved = await approveSeparation(admin, created.code, { version: 1 });
    expect(approved.data.status).toBe('inactive');
    const events = await scoped(where().head, (tx) =>
      readEmploymentEvents(tx, { employeeId: created.id }),
    );
    expect(events.map((event) => event.toStatus)).toEqual(['inactive', 'active', 'inactive']);
  });

  it('keeps the database rules: superseded once, no reopening a settlement, a closed request stays closed', async () => {
    const { created, admin } = await rehireSequence('manual');
    const reopen = await adminAttempt(
      database.adminUrl,
      `update workforce.separation set superseded_at = null where employee_id = '${created.id}'`,
    );
    expect(reopen).toContain('a separation is superseded once');

    const other = await hire({ code: '200200', fullName: 'Second Person' });
    await recordSeparation(admin, other.code, draft);
    await approveSeparation(admin, other.code, { version: 1 });
    const notApplicable = await adminAttempt(
      database.adminUrl,
      `update workforce.separation set fnf_status = 'not_applicable' where employee_id = '${other.id}'`,
    );
    expect(notApplicable).toContain('only moves from pending to settled');

    await requestAccess(admin, other.code, { note: 'Branch user' });
    const [request] = await listOpenAccessRequests(caller(where().head));
    await fulfilAccessRequest(admin, request?.id ?? '', { version: request?.version ?? 1 });
    const reclosed = await adminAttempt(
      database.adminUrl,
      `update workforce.access_request set closed_at = now() where id = '${request?.id ?? ''}'`,
    );
    expect(reclosed).toContain('a closed access request does not change');
  });
});

describe('conflicts do not leak the separation', () => {
  beforeEach(seedOrg);

  const withoutSeparation = [
    'workforce.employee.view',
    'workforce.employee.edit',
    'workforce.employee-status.edit',
    'workforce.separation.save',
  ];

  async function staleSetup() {
    const created = await hire();
    const place = where();
    await recordSeparation(deps(place.head), created.code, {
      ...draft,
      remarks: 'private note',
    });
    const body = {
      fullName: 'Priya N. Nair',
      designation: 'Plant manager',
      dateOfJoining: '2024-04-01',
      workEmail: '',
      mobile: '',
      companyId: place.company.id,
      homeBranchId: place.branch.id,
      version: 1,
    };
    await updateEmployee(deps(place.head), created.code, body);
    return { created, place, body };
  }

  it('on a stale PATCH', async () => {
    const { created, place, body } = await staleSetup();
    const error = writeFailure(
      await rejection(() => updateEmployee(deps(place.head), created.code, body)),
    );
    const raw = error.toBody();
    const server = raw.conflict?.server as { separation: { remarks: string } | null };
    expect(server.separation?.remarks).toBe('private note');

    const hidden = redactConflict(raw, new Set(withoutSeparation));
    expect(JSON.stringify(hidden)).not.toContain('private note');
    expect((hidden.conflict?.server as { separation: unknown }).separation).toBeNull();
    const shown = redactConflict(raw, new Set([...withoutSeparation, 'workforce.separation.view']));
    expect(JSON.stringify(shown)).toContain('private note');
  });

  it('on a stale status change', async () => {
    const { created, place } = await staleSetup();
    const error = writeFailure(
      await rejection(() =>
        setEmployeeStatus(deps(place.head), created.code, {
          status: 'inactive',
          reason: 'Left',
          effectiveOn: '2026-11-15',
          version: 1,
        }),
      ),
    );
    const hidden = redactConflict(error.toBody(), new Set(withoutSeparation));
    expect(JSON.stringify(hidden)).not.toContain('private note');
    expect((hidden.conflict?.server as { separation: unknown }).separation).toBeNull();
  });

  it('on a stale separation write, which never carries the record', async () => {
    const { created, place } = await staleSetup();
    const error = writeFailure(
      await rejection(() => approveSeparation(deps(place.head), created.code, { version: 9 })),
    );
    expect(JSON.stringify(error.toBody())).not.toContain('private note');
  });
});

describe('branch scope on access requests', () => {
  beforeEach(seedOrg);

  it('hides another branch from listing and from fulfilment', async () => {
    const tenant = home();
    const place = where();
    const second = tenant.companies[1];
    const secondBranch = tenant.branches.find((item) => item.companyId === second?.id);
    const branchUser = tenant.users.branch.find(
      (user) => user.assignment.level === 'branch' && user.assignment.branchId === place.branch.id,
    );
    if (!second || !secondBranch || !branchUser) {
      throw new Error('the fixture needs two branches and a branch user');
    }
    const near = await hire({ code: '1', fullName: 'Near Person' });
    const far = await hire({
      code: '2',
      fullName: 'Far Person',
      place: { company: second, branch: secondBranch, head: place.head },
    });
    await requestAccess(deps(place.head), near.code, { note: 'near' });
    await requestAccess(deps(place.head), far.code, { note: 'far' });

    const all = await listOpenAccessRequests(caller(place.head));
    expect(all.map((item) => item.employeeCode).sort()).toEqual(['1', '2']);
    const narrow = await listOpenAccessRequests(caller(branchUser));
    expect(narrow.map((item) => item.employeeCode)).toEqual(['1']);

    const farRequest = all.find((item) => item.employeeCode === '2');
    const access = deps(branchUser, { granted: ['workforce.access-request.approve'] });
    const hidden = writeFailure(
      await rejection(() =>
        fulfilAccessRequest(access, farRequest?.id ?? '', { version: farRequest?.version ?? 1 }),
      ),
    );
    expect(hidden.code).toBe('WRITE-002');
    const nearRequest = all.find((item) => item.employeeCode === '1');
    const done = await fulfilAccessRequest(access, nearRequest?.id ?? '', {
      version: nearRequest?.version ?? 1,
    });
    expect(done.data.state).toBe('fulfilled');
  });

  it('needs the approve key to fulfil', async () => {
    const created = await hire();
    const place = where();
    await requestAccess(deps(place.head), created.code, { note: 'x' });
    const [request] = await listOpenAccessRequests(caller(place.head));
    const refused = await rejection(() =>
      fulfilAccessRequest(deps(place.head, { granted: ['workforce.employee.edit'] }), request?.id ?? '', {
        version: request?.version ?? 1,
      }),
    );
    expect(String((refused as Error).message)).toContain('workforce.access-request.approve');
  });
});
