import { gateStopErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findOpenStopLinks } from '../infra/gate-stop-repository';
import { EXPECTED_RECEIPT_FIELD, GateRefusal } from './refusal';

/** Refuses the first expected receipt that is on a vehicle still held at the gate. */
export async function assertNoReceiptHeld(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<void> {
  const [held] = await findOpenStopLinks(tx, expectedReceiptIds);
  if (held) {
    throw new GateRefusal(
      gateStopErrors.expectedReceiptHeld,
      EXPECTED_RECEIPT_FIELD,
      held.expectedReceiptId,
    );
  }
}
