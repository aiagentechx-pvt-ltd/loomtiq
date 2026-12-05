import { inboundSummarySchema, type InboundSummary } from '@loomtiq/contracts';
import { countBoardReceipts } from '../infra/read-queries';
import { businessDateFor } from './arrival-window';
import { readInScope, type PurchasingReadCaller } from './read-support';

/** The tile counts of the caller's branches, worked out at the active branch's business date. */
export async function readInboundSummary(caller: PurchasingReadCaller): Promise<InboundSummary> {
  const businessDate = await businessDateFor(caller, 'businessDate');
  return readInScope(caller, async (tx) =>
    inboundSummarySchema.parse({
      businessDate,
      expectedToday: await countBoardReceipts(tx, {
        stages: ['expected'],
        arrivalFrom: businessDate,
        arrivalTo: businessDate,
      }),
      overdue: await countBoardReceipts(tx, { stages: ['expected'], arrivalBefore: businessDate }),
      unloading: await countBoardReceipts(tx, { stages: ['unloading'] }),
    }),
  );
}
