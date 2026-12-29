import { uuidv7 } from '@loomtiq/db';
import { executeCommand, WriteError, type WriteCaller } from '@loomtiq/write';
import { recordGateInCommand } from '../../index';
import { gateVisit } from '../../infra/schema';
import {
  ALL_KEYS,
  callerWith,
  ExpectedReceipts,
  home,
  readAs,
  storeStop,
  VEHICLE_REF,
} from './gate-fixture';
import { stopOptionsFor } from './stop-fixture';

export const receipts = new ExpectedReceipts();
export const STOPPED_AT = new Date('2026-12-07T04:30:00.000Z');
export const RECORDED = 'recorded';

export function gateInBody(expectedReceiptIds: string[], overrides: object = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    vehicleRef: VEHICLE_REF,
    driverName: 'Ravi',
    expectedReceiptIds,
    ...overrides,
  };
}

/** A gate-in of a person who holds these keys, handed over as the route does. */
export async function gateIn(
  body: unknown,
  keys: readonly string[] = ALL_KEYS,
  caller?: WriteCaller,
) {
  const options = { ...stopOptionsFor(receipts), granted: new Set(keys) };
  return executeCommand(
    caller ?? (await callerWith(home().user, keys)),
    recordGateInCommand(options),
    body,
  );
}

/** `recorded`, or the code of the refusal; any other failure is a test failure. */
export async function gateInOutcome(body: unknown, keys?: readonly string[]): Promise<string> {
  try {
    await gateIn(body, keys);
    return RECORDED;
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody().code;
    }
    throw error;
  }
}

export const heldStop = (expectedReceiptIds: string[]) =>
  storeStop(home().user, {
    branchId: home().branch.id,
    expectedReceiptIds,
    stoppedAt: STOPPED_AT,
  });

export const storedVisits = () => readAs(home().user, (tx) => tx.select().from(gateVisit));
