import 'reflect-metadata';
import type { GateVisitResult } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { useTestDatabase } from '@loomtiq/testing';
import { buildModulePorts } from '../modules/ports';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();

describe('#2109 every gate visit of a delivery, through the port the host gives purchasing', () => {
  const { step, startShift } = useInspectionHost(database);

  function gateIn(shift: InspectionShift, expectedReceiptId: string): Promise<GateVisitResult> {
    return step(shift, {
      method: 'POST',
      path: '/v1/gate/visits',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        vehicleRef: 'DHAKA-METRO-11-4455',
        driverName: 'Demo driver',
        expectedReceiptIds: [expectedReceiptId],
      },
    });
  }

  function gateOut(shift: InspectionShift, gateVisitId: string): Promise<GateVisitResult> {
    return step(shift, {
      method: 'POST',
      path: `/v1/gate/visits/${gateVisitId}/gate-out`,
      bearer: shift.owner,
      body: { commandId: uuidv7(), businessDate: shift.seeded.businessDate, gateVisitId },
    });
  }

  async function visitsOf(shift: InspectionShift, expectedReceiptId: string) {
    const resolver = orgScopeResolver(database.app);
    const { findGateVisitsOfReceipts } = buildModulePorts({
      db: database.app,
      resolver,
    }).purchasing;
    if (!findGateVisitsOfReceipts) {
      throw new Error('The host gives purchasing no read of every gate visit.');
    }
    const visits = await withScopedTransaction(
      database.app,
      { ...shift.ownerIdentity, assignment: { level: 'corporate' } },
      resolver,
      (tx) => findGateVisitsOfReceipts(tx, [expectedReceiptId]),
    );
    return visits.get(expectedReceiptId);
  }

  it('#2109 TC2 lists both visits, the oldest first, each with its own times', async () => {
    const shift = await startShift();
    const [expectedReceiptId] = shift.seeded.expectedReceiptIds;
    if (!expectedReceiptId) {
      throw new Error('The seed made no expected receipt.');
    }
    const first = await gateIn(shift, expectedReceiptId);
    const firstLeft = await gateOut(shift, first.gateVisitId);
    if (!firstLeft.gateOutAt) {
      throw new Error(`Gate visit ${first.gateVisitId} has no gate-out time.`);
    }
    const second = await gateIn(shift, expectedReceiptId);

    expect(await visitsOf(shift, expectedReceiptId)).toEqual([
      {
        gateVisitId: first.gateVisitId,
        gateInAt: new Date(first.gateInAt),
        gateOutAt: new Date(firstLeft.gateOutAt),
        expectedReceiptIds: [expectedReceiptId],
      },
      {
        gateVisitId: second.gateVisitId,
        gateInAt: new Date(second.gateInAt),
        gateOutAt: null,
        expectedReceiptIds: [expectedReceiptId],
      },
    ]);
  });
});
