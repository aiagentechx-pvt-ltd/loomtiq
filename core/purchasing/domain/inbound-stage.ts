import type { InboundStage } from '@loomtiq/contracts';

/** A goods receipt that is not discarded, as far as it decides the stage of its expected receipt. */
export interface StagedReceipt {
  readonly id: string;
  readonly status: string;
  /** Null until the unloading timer is completed. */
  readonly unloadingCompletedAt: Date | null;
  /** Null until it is confirmed. */
  readonly confirmedAt: Date | null;
}

/** What decides the stage of an expected receipt. */
export interface StagedDelivery<T extends StagedReceipt> {
  readonly receipts: readonly T[];
  /** A part is confirmed and something of the delivery is still expected. */
  readonly hasRest: boolean;
}

function newestDraftOf<T extends StagedReceipt>(receipts: readonly T[]): T | undefined {
  return receipts
    .filter((receipt) => receipt.status === 'draft')
    .sort((a, b) => b.id.localeCompare(a.id))[0];
}

function lastConfirmedOf<T extends StagedReceipt>(receipts: readonly T[]): T | undefined {
  const confirmedAt = (receipt: T) => receipt.confirmedAt?.getTime() ?? 0;
  return receipts
    .filter((receipt) => receipt.status === 'confirmed')
    .sort((a, b) => confirmedAt(b) - confirmedAt(a) || b.id.localeCompare(a.id))[0];
}

/**
 * The goods receipt that decides the stage: the newest draft, or else the last confirmed one. With
 * nothing still expected a confirmed one wins, because a draft left over from older data cannot be
 * confirmed any more.
 */
export function newestReceipt<T extends StagedReceipt>({
  receipts,
  hasRest,
}: StagedDelivery<T>): T | undefined {
  const draft = newestDraftOf(receipts);
  const confirmed = lastConfirmedOf(receipts);
  return hasRest ? (draft ?? confirmed) : (confirmed ?? draft);
}

/** The stage of an expected receipt (ADR-0025, amendment of 25 Dec 2026, R4). */
export function stageOf(delivery: StagedDelivery<StagedReceipt>): InboundStage {
  const receipt = newestReceipt(delivery);
  if (!receipt) {
    return 'expected';
  }
  if (receipt.status === 'confirmed') {
    return delivery.hasRest ? 'part_received' : 'confirmed';
  }
  return receipt.unloadingCompletedAt ? 'in_review' : 'unloading';
}
