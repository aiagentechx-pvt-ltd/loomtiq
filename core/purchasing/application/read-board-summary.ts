import { inboundSummarySchema, type InboundSummary } from '@loomtiq/contracts';
import { countBoardReceipts } from '../infra/read-queries';
import { boundsOf, businessDateFor } from './arrival-window';
import { readInScope, type PurchasingReadCaller } from './read-support';

/** The tile counts over the same branches as the board (the caller's scope), dated by the active branch's business date. */
export async function readInboundSummary(caller: PurchasingReadCaller): Promise<InboundSummary> {
  const businessDate = await businessDateFor(caller);
  return readInScope(caller, async (tx) =>
    inboundSummarySchema.parse({
      businessDate,
      expectedToday: await countBoardReceipts(tx, {
        stages: ['expected'],
        ...boundsOf('today', businessDate),
      }),
      overdue: await countBoardReceipts(tx, {
        stages: ['expected'],
        ...boundsOf('overdue', businessDate),
      }),
      unloading: await countBoardReceipts(tx, { stages: ['unloading'] }),
    }),
  );
}
