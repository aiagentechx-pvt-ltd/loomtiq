import { inboundSummarySchema, type InboundSummary } from '@loomtiq/contracts';
import { MILLISECONDS_PER_MINUTE } from '../domain/dock-to-stock';
import { countBoardTiles, findUnloadingStarts } from '../infra/read-queries';
import { boundsOf, businessDateFor } from './arrival-window';
import { readInScope, type PurchasingReadCaller } from './read-support';

/**
 * Whole minutes, rounded down, that these goods receipts have been unloading on average at `now`;
 * null when none is. A start after `now` counts as zero for its own receipt and never pulls the others down.
 */
function averageUnloadingMinutes(startedAt: readonly Date[], now: Date): number | null {
  if (startedAt.length === 0) {
    return null;
  }
  const totalMilliseconds = startedAt.reduce(
    (total, start) => total + Math.max(0, now.getTime() - start.getTime()),
    0,
  );
  return Math.floor(totalMilliseconds / (startedAt.length * MILLISECONDS_PER_MINUTE));
}

/**
 * The tile counts over the same branches as the board (the caller's scope), dated by the active branch's
 * business date. The unloading average needs the host's clock and is null without one.
 */
export async function readInboundSummary(caller: PurchasingReadCaller): Promise<InboundSummary> {
  const businessDate = await businessDateFor(caller);
  const now = caller.now?.() ?? null;
  return readInScope(caller, async (tx) => {
    const tiles = await countBoardTiles(tx, {
      today: boundsOf('today', businessDate),
      overdue: boundsOf('overdue', businessDate),
      nextSevenDays: boundsOf('next_7_days', businessDate),
    });
    const unloadingAverageMinutes = now
      ? averageUnloadingMinutes(await findUnloadingStarts(tx), now)
      : null;
    return inboundSummarySchema.parse({ businessDate, ...tiles, unloadingAverageMinutes });
  });
}
