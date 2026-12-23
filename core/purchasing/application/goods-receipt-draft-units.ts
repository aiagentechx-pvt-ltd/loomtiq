import { receivedUnitErrors, type SaveGoodsReceiptDraftInput } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findPalletsOfReceipt } from '../infra/received-unit-queries';
import { lockGoodsReceipt } from '../infra/unloading-repository';
import { loadOpenDraft } from './goods-receipt-load';
import { refuseWith } from './errors';

const PALLETS_NAMED = 5;

/** The pallet codes for a message: the first few, then how many more there are. */
function palletNames(codes: readonly string[]): string {
  const shown = codes.slice(0, PALLETS_NAMED).join(', ');
  const hidden = codes.length - PALLETS_NAMED;
  return hidden > 0 ? `${shown} and ${hidden} more` : shown;
}

/**
 * Refuses a save that moves a draft to another expected receipt (or none) once units are scanned
 * for it. It takes the receipt row lock first, as a scan and a pallet close do, so a unit being
 * recorded at the same moment is either seen here or waits for this save. A pallet exists only
 * once a unit opened it, so any pallet means received units.
 */
export async function assertExpectedReceiptKeptWithUnits(
  tx: AppDatabase,
  input: SaveGoodsReceiptDraftInput,
  branchId: string,
): Promise<void> {
  if (input.goodsReceiptId === null) {
    return;
  }
  await lockGoodsReceipt(tx, input.goodsReceiptId);
  const current = await loadOpenDraft(tx, input.goodsReceiptId, branchId);
  // A stale save is refused as a conflict further on: its clerk must not be told to discard a newer draft.
  const isStale = current.version !== input.expectedVersion;
  if (isStale || current.expectedReceiptId === input.expectedReceiptId) {
    return;
  }
  const pallets = await findPalletsOfReceipt(tx, current.id);
  if (pallets.length > 0) {
    refuseWith(
      receivedUnitErrors.expectedReceiptHasReceivedUnits,
      'expectedReceiptId',
      `pallets ${palletNames(pallets.map(({ code }) => code))}`,
    );
  }
}
