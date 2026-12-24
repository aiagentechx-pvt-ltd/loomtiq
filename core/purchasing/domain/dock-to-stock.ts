/** What quality decided on the lots of one goods receipt. */
export interface ReceiptReleases {
  /** Inspection requests that are neither decided nor cancelled. */
  readonly openRequests: number;
  /** The newest release or partial release; null when nothing was released. */
  readonly lastReleasedAt: Date | null;
}

export interface StockedReceipt {
  readonly gateInAt: Date;
  readonly confirmedAt: Date;
  /** Null when the receipt opened no inspection request, so its stock was available at once. */
  readonly releases: ReceiptReleases | null;
}

export type DockToStock =
  | { readonly state: 'measured'; readonly minutes: number }
  | { readonly state: 'waiting' }
  | { readonly state: 'left_out' };

export const MILLISECONDS_PER_MINUTE = 60_000;

/**
 * Whole minutes from the vehicle's gate-in until all stock of the receipt was available. A gate-in after
 * the confirmation belongs to a later delivery, so that receipt is left out, inspected or not.
 */
export function dockToStockOf({ gateInAt, confirmedAt, releases }: StockedReceipt): DockToStock {
  if (gateInAt > confirmedAt) {
    return { state: 'left_out' };
  }
  if (releases === null) {
    return measured(gateInAt, confirmedAt);
  }
  if (releases.openRequests > 0) {
    return { state: 'waiting' };
  }
  if (releases.lastReleasedAt === null) {
    return { state: 'left_out' };
  }
  const { lastReleasedAt } = releases;
  return measured(gateInAt, lastReleasedAt > confirmedAt ? lastReleasedAt : confirmedAt);
}

function measured(from: Date, to: Date): DockToStock {
  const minutes = Math.floor((to.getTime() - from.getTime()) / MILLISECONDS_PER_MINUTE);
  return { state: 'measured', minutes };
}

/** The middle value, or the mean of the two middle values rounded down; null when there is none. */
export function medianMinutes(minutes: readonly number[]): number | null {
  const sorted = [...minutes].sort((left, right) => left - right);
  const upper = sorted[Math.floor(sorted.length / 2)];
  const lower = sorted[Math.floor((sorted.length - 1) / 2)];
  if (upper === undefined || lower === undefined) {
    return null;
  }
  return Math.floor((lower + upper) / 2);
}
