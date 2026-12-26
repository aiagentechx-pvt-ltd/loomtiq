import { uuidv7 } from '@loomtiq/db';
import { WriteError, type executeCommand } from '@loomtiq/write';
import type { GateStopResult } from '@loomtiq/contracts';
import type { GateCommandOptions } from '../../index';
import { gateStop, gateStopExpectedReceipt } from '../../infra/schema';
import { home, optionsFor, readAs, VEHICLE_REF, type ExpectedReceipts } from './gate-fixture';

/** Two reasons a pack could list; the second says too little alone. */
export const REASON = 'papers_missing';
export const REASON_WITH_NOTE = 'other';

export function stopOptionsFor(receipts: ExpectedReceipts): GateCommandOptions {
  const { branchId, ports } = optionsFor(receipts);
  const stopReasons = () => [
    { code: REASON, messageKey: 'pack.sample.papers_missing', noteRequired: false },
    { code: REASON_WITH_NOTE, messageKey: 'pack.sample.other', noteRequired: true },
  ];
  return { branchId, ports: { ...ports, stopReasons } };
}

/** What a guard sends to stop a vehicle that brings these expected receipts. */
export function stopBody(expectedReceiptIds: readonly string[], overrides: object = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    vehicleRef: VEHICLE_REF,
    driverName: 'Ravi',
    expectedReceiptIds,
    reasonCode: REASON,
    ...overrides,
  };
}

/** The status the stop took, or the code of the refusal; any other failure is a test failure. */
export async function stopOutcome(
  stopped: ReturnType<typeof executeCommand<unknown, GateStopResult>>,
): Promise<string> {
  try {
    return (await stopped).data.status;
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody().code;
    }
    throw error;
  }
}

export const storedStops = () => readAs(home().user, (tx) => tx.select().from(gateStop));

export const storedStopLinks = () =>
  readAs(home().user, (tx) => tx.select().from(gateStopExpectedReceipt));
