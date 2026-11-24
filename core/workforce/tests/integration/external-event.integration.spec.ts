import { AuthError } from '@loomtiq/auth';
import { ownEmploymentSource } from '@loomtiq/contracts';
import { WriteError } from '@loomtiq/write';
import type { EmploymentEventBatch, EmploymentSource, ExternalEmploymentEvent } from '../../domain';
import {
  applyExternalEmploymentEvent,
  listEmployees,
  pullEmploymentEvents,
  readEmployeeByCode,
  readEmploymentEvents,
} from '../../application';
import { adminAttempt } from './admin.sql-escape';
import { away, caller, database, deps, home, scoped, seedOrg, where } from './support';

const SYNC = 'workforce.employee-sync.save';

/** A feed held in memory, handed out in pages. Stands in for a customer's HRMS. */
class InMemoryEmploymentSource implements EmploymentSource {
  readonly name = 'acme-hrms';
  readonly pulls: Array<string | null> = [];

  constructor(
    private readonly events: readonly unknown[],
    private readonly pageSize = 2,
  ) {}

  pull(cursor: string | null): Promise<EmploymentEventBatch> {
    this.pulls.push(cursor);
    const start = cursor === null ? 0 : Number(cursor);
    const end = start + this.pageSize;
    return Promise.resolve({
      events: this.events.slice(start, end),
      next: end < this.events.length ? String(end) : null,
    });
  }
}

async function rejection(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to fail');
}

function failureOf(error: unknown): WriteError {
  if (error instanceof WriteError) {
    return error;
  }
  throw error;
}

function joined(eventId: string, externalRef: string, code: string): ExternalEmploymentEvent {
  const place = where();
  return {
    source: 'acme-hrms',
    eventId,
    externalRef,
    kind: 'joined',
    code,
    fullName: 'Ravi Menon',
    designation: 'Supervisor',
    dateOfJoining: '2025-02-03',
    workEmail: null,
    mobile: null,
    companyCode: place.company.code,
    branchCode: place.branch.code,
  };
}

describe('external employment events', () => {
  beforeEach(seedOrg);

  function integration() {
    return deps(where().head, { integrator: true, granted: [SYNC] });
  }

  it('creates an employee from a joined event, once, however often it is delivered', async () => {
    const event = joined('evt-1', 'EXT-77', 'X-100');
    const first = await applyExternalEmploymentEvent(integration(), event);
    expect(first.outcome).toBe('applied');
    const second = await applyExternalEmploymentEvent(integration(), event);
    expect(second).toMatchObject({ outcome: 'duplicate', employeeId: first.employeeId });

    const read = await readEmployeeByCode(caller(where().head), 'X-100');
    expect(read).toMatchObject({
      id: first.employeeId,
      source: 'acme-hrms',
      externalRef: 'EXT-77',
      status: 'active',
      companyId: where().company.id,
      homeBranchId: where().branch.id,
    });
    expect((await listEmployees(caller(where().head), {})).total).toBe(1);
  });

  it('turns a status_changed event into one outbox row, once', async () => {
    await applyExternalEmploymentEvent(integration(), joined('evt-1', 'EXT-77', 'X-100'));
    const left: ExternalEmploymentEvent = {
      source: 'acme-hrms',
      eventId: 'evt-2',
      externalRef: 'EXT-77',
      kind: 'status_changed',
      status: 'inactive',
      reason: 'Left the company',
      effectiveOn: '2026-11-15',
    };
    const first = await applyExternalEmploymentEvent(integration(), left);
    const replay = await applyExternalEmploymentEvent(integration(), left);
    expect(first.outcome).toBe('applied');
    expect(replay.outcome).toBe('duplicate');

    const read = await readEmployeeByCode(caller(where().head), 'X-100');
    expect(read).toMatchObject({
      status: 'inactive',
      statusReason: 'Left the company',
      statusEffectiveOn: '2026-11-15',
      version: 2,
    });
    const events = await scoped(where().head, (tx) => readEmploymentEvents(tx));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ trigger: 'external', toStatus: 'inactive' });
  });

  it('applies a profile update and records a no-change status event without an outbox row', async () => {
    await applyExternalEmploymentEvent(integration(), joined('evt-1', 'EXT-77', 'X-100'));
    await applyExternalEmploymentEvent(integration(), {
      source: 'acme-hrms',
      eventId: 'evt-2',
      externalRef: 'EXT-77',
      kind: 'profile_updated',
      designation: 'Senior supervisor',
      mobile: '+91 90000 00000',
    });
    const same = await applyExternalEmploymentEvent(integration(), {
      source: 'acme-hrms',
      eventId: 'evt-3',
      externalRef: 'EXT-77',
      kind: 'status_changed',
      status: 'active',
      reason: 'Still here',
      effectiveOn: '2026-11-15',
    });
    expect(same.outcome).toBe('applied');
    const read = await readEmployeeByCode(caller(where().head), 'X-100');
    expect(read).toMatchObject({
      fullName: 'Ravi Menon',
      designation: 'Senior supervisor',
      mobile: '+91 90000 00000',
      status: 'active',
    });
    expect(await scoped(where().head, (tx) => readEmploymentEvents(tx))).toHaveLength(0);
  });

  it('refuses a bad event, keeps a failure receipt, and does not try it again', async () => {
    const orphan: ExternalEmploymentEvent = {
      source: 'acme-hrms',
      eventId: 'evt-9',
      externalRef: 'EXT-NOBODY',
      kind: 'status_changed',
      status: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-11-15',
    };
    const first = await applyExternalEmploymentEvent(integration(), orphan);
    expect(first).toMatchObject({ outcome: 'failed', employeeId: null });
    expect(first.reason).toContain('not found');
    await applyExternalEmploymentEvent(integration(), joined('evt-8', 'EXT-NOBODY', 'X-9'));
    const again = await applyExternalEmploymentEvent(integration(), orphan);
    expect(again).toMatchObject({ outcome: 'failed' });
    expect(await readEmployeeByCode(caller(where().head), 'X-9')).toMatchObject({
      status: 'active',
    });
  });

  it('holds an event to the rules of the screens, and refuses it cleanly', async () => {
    const base = joined('evt-v', 'EXT-V', 'X-V');
    const bad: Array<[string, Record<string, unknown>, string]> = [
      ['a date that is not on the calendar', { dateOfJoining: '2025-02-31' }, 'dateOfJoining'],
      ['a code with spaces', { code: 'X 1' }, 'code'],
      ['a blank name', { fullName: '   ' }, 'fullName'],
      ['a long designation', { designation: 'x'.repeat(201) }, 'designation'],
      ['a bad email', { workEmail: 'not-an-email' }, 'workEmail'],
      ['a bad mobile', { mobile: 'abc' }, 'mobile'],
    ];
    for (const [index, [, change, field]] of bad.entries()) {
      const result = await applyExternalEmploymentEvent(integration(), {
        ...base,
        ...change,
        eventId: `evt-bad-${index}`,
      });
      expect(result.outcome).toBe('failed');
      expect(result.reason).toContain(field);
    }
    expect((await listEmployees(caller(where().head), {})).total).toBe(0);
    const ok = await applyExternalEmploymentEvent(integration(), base);
    expect(ok.outcome).toBe('applied');
    const badStatusDate = await applyExternalEmploymentEvent(integration(), {
      source: 'acme-hrms',
      eventId: 'evt-bad-date',
      externalRef: 'EXT-V',
      kind: 'status_changed',
      status: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-13-01',
    });
    expect(badStatusDate.outcome).toBe('failed');
  });

  it('refuses a joined event for an inactive company', async () => {
    const place = where();
    expect(
      await adminAttempt(
        database.adminUrl,
        `update org.company set active = false where id = '${place.company.id}'`,
      ),
    ).toBeNull();
    const result = await applyExternalEmploymentEvent(integration(), joined('evt-1', 'E1', 'X-1'));
    expect(result.outcome).toBe('failed');
    expect(result.reason).toContain('companyCode: The company is inactive.');
  });

  it('applies two simultaneous deliveries of one event once, and neither fails', async () => {
    const event = joined('evt-race', 'EXT-5', 'X-5');
    const results = await Promise.all([
      applyExternalEmploymentEvent(integration(), event),
      applyExternalEmploymentEvent(integration(), event),
    ]);
    expect(results.map((result) => result.outcome).sort()).toEqual(['applied', 'duplicate']);
    expect((await listEmployees(caller(where().head), {})).total).toBe(1);
  });

  it('keeps the same event id in another tenant independent', async () => {
    const other = away();
    const company = other.companies[0];
    const branch = other.branches.find((item) => item.companyId === company?.id);
    if (!company || !branch) {
      throw new Error('the fixture needs a second tenant company');
    }
    await applyExternalEmploymentEvent(integration(), joined('evt-1', 'EXT-77', 'X-100'));
    const elsewhere = await applyExternalEmploymentEvent(
      deps(other.users.corporate, { integrator: true, granted: [SYNC] }),
      {
        ...joined('evt-1', 'EXT-77', 'X-100'),
        companyCode: company.code,
        branchCode: branch.code,
      },
    );
    expect(elsewhere.outcome).toBe('applied');
  });

  it('refuses a caller that is not an integration, and an event from the built-in source', async () => {
    const user = deps(where().head, { granted: [] });
    expect(
      await rejection(() => applyExternalEmploymentEvent(user, joined('evt-1', 'E', 'X-1'))),
    ).toBeInstanceOf(AuthError);
    const builtIn = await rejection(() =>
      applyExternalEmploymentEvent(integration(), {
        ...joined('evt-1', 'E', 'X-1'),
        source: ownEmploymentSource,
      }),
    );
    expect(failureOf(builtIn).code).toBe('WRITE-001');
  });

  it('refuses a branch that is not in the named company, and a reused code', async () => {
    const second = home().companies[1];
    if (!second) {
      throw new Error('the fixture needs two companies');
    }
    const wrongCompany = await applyExternalEmploymentEvent(integration(), {
      ...joined('evt-1', 'E1', 'X-1'),
      companyCode: second.code,
    });
    expect(wrongCompany.outcome).toBe('failed');
    expect(wrongCompany.reason).toContain('The home branch does not belong to this company.');
    await applyExternalEmploymentEvent(integration(), joined('evt-2', 'E2', 'X-2'));
    const reused = await applyExternalEmploymentEvent(integration(), joined('evt-3', 'E3', 'x-2'));
    expect(reused).toMatchObject({ outcome: 'failed' });
    expect(reused.reason).toContain('code: Already exists');
    const sameRef = await applyExternalEmploymentEvent(integration(), joined('evt-4', 'E2', 'X-4'));
    expect(sameRef.reason).toContain('An employee with this reference already exists.');
  });

  it('keeps the external reference unique per tenant and source in the database', async () => {
    await applyExternalEmploymentEvent(integration(), joined('evt-1', 'EXT-77', 'X-100'));
    const place = where();
    const duplicate = await adminAttempt(
      database.adminUrl,
      `insert into workforce.employee (id, tenant_id, created_by, updated_by, code, full_name, designation, date_of_joining, company_id, home_branch_id, source, external_ref)
       values (gen_random_uuid(), '${place.head.tenantId}', '${place.head.id}', '${place.head.id}', 'Y-1', 'N', 'D', '2025-01-01', '${place.company.id}', '${place.branch.id}', 'acme-hrms', 'EXT-77')`,
    );
    expect(duplicate).toContain('employee_tenant_source_external_ref_uidx');
    const otherSource = await adminAttempt(
      database.adminUrl,
      `insert into workforce.employee (id, tenant_id, created_by, updated_by, code, full_name, designation, date_of_joining, company_id, home_branch_id, source, external_ref)
       values (gen_random_uuid(), '${place.head.tenantId}', '${place.head.id}', '${place.head.id}', 'Y-2', 'N', 'D', '2025-01-01', '${place.company.id}', '${place.branch.id}', 'other-hrms', 'EXT-77')`,
    );
    expect(otherSource).toBeNull();
  });

  it('pulls a feed page by page from an in-memory source and skips what it has seen', async () => {
    const feed: unknown[] = [
      joined('evt-1', 'EXT-1', 'F-1'),
      joined('evt-2', 'EXT-2', 'F-2'),
      { ...joined('evt-bad', 'EXT-3', 'F-3'), dateOfJoining: '2025-02-31' },
      {
        source: 'acme-hrms',
        eventId: 'evt-3',
        externalRef: 'EXT-1',
        kind: 'status_changed',
        status: 'inactive',
        reason: 'Left',
        effectiveOn: '2026-11-15',
      },
    ];
    const source = new InMemoryEmploymentSource(feed);
    const first = await pullEmploymentEvents(integration(), source, null);
    expect(first).toEqual({ applied: 2, duplicates: 0, failed: [], next: '2' });
    const second = await pullEmploymentEvents(integration(), source, first.next);
    // The bad event is skipped and reported. The good one after it is still applied.
    expect(second).toMatchObject({ applied: 1, duplicates: 0, next: null });
    expect(second.failed).toHaveLength(1);
    expect(second.failed[0]).toMatchObject({ eventId: 'evt-bad' });
    expect(second.failed[0]?.reason).toContain('dateOfJoining');
    const replay = await pullEmploymentEvents(integration(), source, null);
    expect(replay).toEqual({ applied: 0, duplicates: 2, failed: [], next: '2' });
    expect(source.pulls).toEqual([null, '2', null]);
    expect((await listEmployees(caller(where().head), { status: 'inactive' })).total).toBe(1);
  });
});
