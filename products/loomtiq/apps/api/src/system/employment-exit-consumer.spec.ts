import { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import { permissions as accessPermissions, type IdentityDirectory } from '@loomtiq/access';
import {
  claimEmploymentEvents,
  findEmployeeSummaryById,
  markEmploymentEventProcessed,
  permissions as workforcePermissions,
  type EmployeeSummary,
  type EmploymentEventView,
} from '@loomtiq/workforce';
import { EmploymentExitConsumer } from './employment-exit-consumer';

vi.mock('@loomtiq/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/db')>()),
  withTenantTransaction: (_db: unknown, _context: unknown, run: (tx: unknown) => unknown) =>
    run({}),
}));

vi.mock('@loomtiq/workforce', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/workforce')>()),
  claimEmploymentEvents: vi.fn(),
  findEmployeeSummaryById: vi.fn(),
  markEmploymentEventProcessed: vi.fn(),
}));

const claim = vi.mocked(claimEmploymentEvents);
const lookup = vi.mocked(findEmployeeSummaryById);
const mark = vi.mocked(markEmploymentEventProcessed);

function event(id: string): EmploymentEventView {
  return {
    id,
    employeeId: `employee-${id}`,
    fromStatus: 'active',
    toStatus: 'active',
    reason: 'Rehired',
    effectiveOn: '2026-11-15',
    trigger: 'admin',
    occurredAt: '2026-11-15T00:00:00.000Z',
    processedAt: null,
  };
}

function employee(id: string): EmployeeSummary {
  return {
    id,
    code: id,
    fullName: id,
    designation: 'Clerk',
    workEmail: null,
    status: 'active',
    companyId: 'company',
    homeBranchId: 'branch',
  };
}

/** Hands out the queue oldest first, skipping processed and excluded events, as the claim does. */
function queue(ids: readonly string[]): Set<string> {
  const processed = new Set<string>();
  claim.mockImplementation((_tx, options) => {
    const next = ids.find((id) => !processed.has(id) && !(options.excludeIds ?? []).includes(id));
    return Promise.resolve(next ? [event(next)] : []);
  });
  mark.mockImplementation((_deps, id) => {
    processed.add(id);
    return Promise.resolve(event(id));
  });
  return processed;
}

function consumer(reports: string[] = []): EmploymentExitConsumer {
  const catalogue = new PermissionCatalogue();
  catalogue.register([...workforcePermissions, ...accessPermissions]);
  return new EmploymentExitConsumer({
    db: {} as AppDatabase,
    catalogue,
    resolver: {} as ScopeResolver,
    identity: {} as IdentityDirectory,
    tenants: () => Promise.resolve(['019e0000-0000-7000-8000-00000000a001']),
    report: (message) => {
      reports.push(message);
    },
  });
}

describe('EmploymentExitConsumer', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('skips an event whose employee cannot be read and goes on with the queue', async () => {
    const processed = queue(['broken', 'fine']);
    lookup.mockImplementation((_tx, id) =>
      id === 'employee-broken'
        ? Promise.reject(new Error('lookup failed'))
        : Promise.resolve(employee(id)),
    );
    const reports: string[] = [];

    const summary = await consumer(reports).runOnce();

    expect(summary).toEqual({ processed: 1, failed: 1 });
    expect([...processed]).toEqual(['fine']);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('event broken');
  });

  it('stops between events once told to, and runs no later pass', async () => {
    const processed = queue(['first', 'second']);
    const running = consumer();
    lookup.mockImplementation((_tx, id) => {
      running.stop();
      return Promise.resolve(employee(id));
    });

    const summary = await running.runOnce();

    expect(summary).toEqual({ processed: 1, failed: 0 });
    expect([...processed]).toEqual(['first']);
    expect(await running.runOnce()).toEqual({ processed: 0, failed: 0 });
    expect([...processed]).toEqual(['first']);
  });
});
