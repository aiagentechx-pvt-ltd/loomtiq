import { inboundSummarySchema, type InboundSummary } from '@loomtiq/contracts';
import { countBoardTiles } from '../infra/read-queries';
import { boundsOf, businessDateFor } from './arrival-window';
import { readInScope, type PurchasingReadCaller } from './read-support';

/** The tile counts over the same branches as the board (the caller's scope), dated by the active branch's business date. */
export async function readInboundSummary(caller: PurchasingReadCaller): Promise<InboundSummary> {
  const businessDate = await businessDateFor(caller);
  return readInScope(caller, async (tx) =>
    inboundSummarySchema.parse({
      businessDate,
      ...(await countBoardTiles(tx, {
        today: boundsOf('today', businessDate),
        overdue: boundsOf('overdue', businessDate),
      })),
    }),
  );
}
