import 'reflect-metadata';
import type { ReceivingMeasures } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  confirmedFabricReceipt,
  fabricRequestRead,
  useInspectionHost,
  type InspectionShift,
} from './inspection-host-support';

const database = useTestDatabase();
const MINUTE_MS = 60_000;
const CONFIRMED_AFTER_MINUTES = 2;
const RELEASED_AFTER_MINUTES = 5;
const NO_DELIVERY = 'The seed made no fabric delivery.';

describe('#1280 dock-to-stock of an inspected receipt, through the host', () => {
  const host = useInspectionHost(database);
  const { step, startShift } = host;

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Gates in the seeded delivery, then confirms its goods receipt, which holds the fabric for inspection. */
  async function receiveGatedInFabric(shift: InspectionShift, gateInAt: Date): Promise<void> {
    const [expectedReceiptId] = shift.seeded.expectedReceiptIds;
    if (!expectedReceiptId) {
      throw new Error(NO_DELIVERY);
    }
    stopClockAt(gateInAt);
    await step(shift, {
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
    stopClockAt(minutesAfter(gateInAt, CONFIRMED_AFTER_MINUTES));
    await confirmedFabricReceipt(host, shift, NO_DELIVERY);
  }

  async function releaseFabric(shift: InspectionShift): Promise<void> {
    const request = await fabricRequestRead(host, shift, 'The fabric has no inspection request.');
    await step(shift, {
      method: 'POST',
      path: `/v1/quality/requests/${request.requestId}/disposition`,
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        requestId: request.requestId,
        expectedRequestVersion: request.version,
        action: 'release',
        reason: null,
      },
    });
  }

  async function dockToStock(shift: InspectionShift) {
    const measures = await step<ReceivingMeasures>(shift, {
      method: 'GET',
      path: '/v1/purchasing/receiving-measures?period=last_30_days',
      bearer: shift.clerk,
    });
    return measures.dockToStock.current;
  }

  it('#1280 TC2 runs from the gate-in to the release', async () => {
    const shift = await startShift();
    const gateInAt = new Date();
    await receiveGatedInFabric(shift, gateInAt);
    stopClockAt(minutesAfter(gateInAt, RELEASED_AFTER_MINUTES));

    await releaseFabric(shift);

    expect(await dockToStock(shift)).toEqual({
      medianMinutes: RELEASED_AFTER_MINUTES,
      receiptCount: 1,
      waitingCount: 0,
    });
  });

  it('#1280 TC3 is not known while the receipt waits for its release', async () => {
    const shift = await startShift();

    await receiveGatedInFabric(shift, new Date());

    expect(await dockToStock(shift)).toEqual({
      medianMinutes: null,
      receiptCount: 0,
      waitingCount: 1,
    });
  });
});

/** Only the date is set, so that nothing waits for a timer. */
function stopClockAt(now: Date): void {
  vi.useFakeTimers({ toFake: ['Date'], now });
}

function minutesAfter(start: Date, minutes: number): Date {
  return new Date(start.getTime() + minutes * MINUTE_MS);
}
