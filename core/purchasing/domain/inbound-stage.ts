import type { InboundStage } from '@loomtiq/contracts';

/** A goods receipt that is not discarded, as far as it decides the stage of its expected receipt. */
export interface StagedReceipt {
  readonly id: string;
  readonly status: string;
  /** Null until the unloading timer is completed. */
  readonly unloadingCompletedAt: Date | null;
}

/** A confirmed goods receipt wins; otherwise the newest draft. */
export function newestReceipt<T extends StagedReceipt>(receipts: readonly T[]): T | undefined {
  const confirmed = receipts.find((receipt) => receipt.status === 'confirmed');
  return confirmed ?? [...receipts].sort((a, b) => b.id.localeCompare(a.id))[0];
}

/** The stage of an expected receipt whose newest goods receipt this is; `expected` without one. */
export function stageOf(receipt: StagedReceipt | undefined): InboundStage {
  if (!receipt) {
    return 'expected';
  }
  if (receipt.status === 'confirmed') {
    return 'confirmed';
  }
  return receipt.unloadingCompletedAt ? 'in_review' : 'unloading';
}
