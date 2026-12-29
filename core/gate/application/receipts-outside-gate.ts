import { gateCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findOnSiteReceiptIds } from '../infra/gate-visit-repository';
import { assertReceiptsCanArrive, type GateCommandOptions } from './gate-in';
import { EXPECTED_RECEIPT_FIELD, GateRefusal } from './refusal';

/** A stop or a slot takes the receipts a gate-in would take, and none that is already inside the gate. */
export async function assertReceiptsOutsideGate(
  options: GateCommandOptions,
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<void> {
  await assertReceiptsCanArrive(options, tx, expectedReceiptIds);
  const [onSiteId] = await findOnSiteReceiptIds(tx, expectedReceiptIds);
  if (onSiteId !== undefined) {
    throw new GateRefusal(
      gateCommandErrors.expectedReceiptOnSite,
      EXPECTED_RECEIPT_FIELD,
      onSiteId,
    );
  }
}
