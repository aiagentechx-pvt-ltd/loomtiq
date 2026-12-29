import { PermissionCatalogue } from '@loomtiq/auth';
import { gateStopErrors } from '@loomtiq/contracts';
import { executeCommand, type CommandDefinition, type WriteCaller } from '@loomtiq/write';
import { GateController } from '../api/gate.controller';
import { decideStop } from '../infra/gate-stop-repository';
import { insertGateVisit } from '../infra/gate-visit-repository';

vi.mock('../infra/gate-visit-repository', () => ({
  insertGateVisit: vi.fn(),
  findOnSiteReceiptLinksOfVehicle: vi.fn(() => Promise.resolve([])),
}));
vi.mock('../infra/dock-slot-repository', () => ({
  lockBookedSlotsOfReceipts: () => Promise.resolve([]),
}));

vi.mock('../infra/gate-stop-repository', () => ({
  decideStop: vi.fn(),
  findOpenStopLinks: vi.fn(() => Promise.resolve([])),
}));
vi.mock('@loomtiq/files', () => ({ attachToRecord: vi.fn() }));
vi.mock('@loomtiq/write', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/write')>()),
  executeCommand: vi.fn(),
}));

const tenantId = '0199b2a0-7c31-7abc-8def-0000000000a1';
const userId = '0199b2a0-7c31-7abc-8def-0000000000a2';
const branchId = '0199b2a0-7c31-7abc-8def-0000000000b1';
const receiptId = '0199b2a0-7c31-7abc-8def-000000000010';
const visitId = '0199b2a0-7c31-7abc-8def-0000000000c1';
const gateInAt = new Date('2026-12-07T04:30:00.000Z');

const body = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000001',
  businessDate: '2026-12-07',
  vehicleRef: 'TRK-4471',
  driverName: 'Ravi',
  expectedReceiptIds: [receiptId],
  gateStopId: '0199b2a0-7c31-7abc-8def-0000000000e1',
};

/** Runs the command the controller built, without the pipeline and its database. */
async function runWithoutDatabase<TInput, TResult>(
  caller: WriteCaller,
  command: CommandDefinition<TInput, TResult>,
  sent: unknown,
) {
  const outcome = await command.handle({
    // The ports are fake and the repositories are mocked, so nothing touches the database.
    tx: {} as never,
    auth: caller.auth,
    scope: { branchIds: [branchId], companyIds: [] },
    actor: caller.actor,
    input: command.schema.parse(sent),
    stamp: { tenantId, actorId: userId, at: gateInAt, version: 1 },
    changeSetId: '0199b2a0-7c31-7abc-8def-0000000000d1',
    executeNested: () => Promise.reject(new Error('gate-in runs no nested command')),
  });
  return { ['data']: outcome.result };
}

function gateInWith(permissions: readonly string[]) {
  const submitted = { id: receiptId, number: 'ER-1', status: 'submitted', branchId };
  const controller = new GateController({
    db: {} as never,
    catalogue: new PermissionCatalogue(),
    resolver: { resolve: () => Promise.resolve({ branchIds: [branchId], companyIds: [] }) },
    ports: { lookupExpectedReceipts: () => Promise.resolve(new Map([[receiptId, submitted]])) },
  });
  const accessPrincipal = {
    loginId: 'guard',
    permissions: new Set(permissions),
    auth: { tenantId, userId, assignment: { level: 'branch', branchId } as const },
    activeBranchId: branchId,
  };
  return controller.recordGateIn({ accessPrincipal }, body);
}

describe('the gate-in route lets a held vehicle in', () => {
  beforeEach(() => {
    vi.mocked(executeCommand).mockImplementation(runWithoutDatabase);
    vi.mocked(insertGateVisit).mockResolvedValue(visitId);
    vi.mocked(decideStop)
      .mockReset()
      .mockResolvedValue({ stoppedAt: gateInAt, decidedAt: gateInAt });
  });

  it('#2002 TC5 refuses a person who may only record a gate-in', async () => {
    await expect(gateInWith(['gate.visit.save'])).rejects.toMatchObject({
      refusal: gateStopErrors.gateStopEditRequired,
    });
    expect(decideStop).not.toHaveBeenCalled();
  });

  it('#2002 TC5 accepts a person who may also decide a stop', async () => {
    const recorded = await gateInWith(['gate.visit.save', 'gate.stop.edit']);

    expect(recorded.data.gateVisitId).toBe(visitId);
    expect(decideStop).toHaveBeenCalledOnce();
  });
});
