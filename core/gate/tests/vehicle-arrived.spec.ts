import { PermissionCatalogue } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import { GateController } from '../api/gate.controller';
import type { GateRequest } from '../api/request';
import type { GatePorts, VehicleArrival } from '../application/ports';

vi.mock('@loomtiq/write', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/write')>()),
  executeCommand: vi.fn(),
}));

const tenantId = '0199b2a0-7c31-7abc-8def-0000000000a1';
const userId = '0199b2a0-7c31-7abc-8def-0000000000a2';
const branchId = '0199b2a0-7c31-7abc-8def-0000000000b1';
const visitId = '0199b2a0-7c31-7abc-8def-0000000000c1';

const body = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000001',
  businessDate: '2026-12-17',
  vehicleRef: 'TRK-4471',
  driverName: 'Ravi',
  expectedReceiptIds: ['0199b2a0-7c31-7abc-8def-000000000010'],
};

const request: GateRequest = {
  accessPrincipal: {
    loginId: 'guard',
    permissions: new Set(),
    auth: { tenantId, userId, assignment: { level: 'branch', branchId } },
    activeBranchId: branchId,
  },
};

function controllerTelling(vehicleArrived: GatePorts['vehicleArrived']): GateController {
  return new GateController({
    // The command is mocked, so the controller never touches the database.
    db: {} as never,
    catalogue: new PermissionCatalogue(),
    resolver: { resolve: () => Promise.resolve({ branchIds: [branchId], companyIds: [] }) },
    ports: { lookupExpectedReceipts: () => Promise.resolve(new Map()), vehicleArrived },
  });
}

const visit = { commandId: body.commandId, gateVisitId: visitId, gateInAt: '', gateOutAt: null };

describe('vehicle arrived (PUSH-T04b)', () => {
  beforeEach(() => {
    vi.mocked(executeCommand).mockReset();
  });

  it('PUSH-T04b TC1 tells the host once after a gate-in commits, with the visit and vehicle', async () => {
    vi.mocked(executeCommand).mockResolvedValue({ ['data']: visit });
    const told: VehicleArrival[] = [];

    const written = await controllerTelling((arrival) => {
      told.push(arrival);
      return Promise.resolve();
    }).recordGateIn(request, body);

    expect(written).toEqual({ ['data']: visit });
    expect(told).toEqual([{ tenantId, branchId, gateVisitId: visitId, vehicleRef: 'TRK-4471' }]);
  });

  it('PUSH-T04b TC1 a refused gate-in tells nobody', async () => {
    vi.mocked(executeCommand).mockRejectedValue(new Error('refused'));
    const vehicleArrived = vi.fn(() => Promise.resolve());

    await expect(controllerTelling(vehicleArrived).recordGateIn(request, body)).rejects.toThrow(
      'refused',
    );
    expect(vehicleArrived).not.toHaveBeenCalled();
  });

  it('PUSH-T04b TC1 a failed notice does not undo or fail the gate-in', async () => {
    vi.mocked(executeCommand).mockResolvedValue({ ['data']: visit });

    const written = await controllerTelling(() =>
      Promise.reject(new Error('push down')),
    ).recordGateIn(request, body);

    expect(written).toEqual({ ['data']: visit });
  });
});
