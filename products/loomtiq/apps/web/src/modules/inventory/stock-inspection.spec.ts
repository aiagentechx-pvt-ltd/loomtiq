import { describe, expect, it } from 'vitest';
import type { LedgerRow, WorklistRow } from '@loomtiq/contracts';
import { inventorySample, MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import { MemoryQualityReadApi, readyRequestSample } from '@loomtiq/quality/ui';
import { findInspectionRequestId } from './stock-inspection';

const [line] = inventorySample.lines;
const [movement] = Object.values(inventorySample.ledger).flat();
if (line === undefined || movement === undefined) throw new Error('The sample holds no stock.');

const receiptId = '0199b2a0-7c31-7abc-8def-780000000001';
const requestId = '0199b2a0-7c31-7abc-8def-780000000002';
const otherRequestId = '0199b2a0-7c31-7abc-8def-780000000003';

const broughtBy = (type: string, id: string): LedgerRow => ({
  ...movement,
  direction: 'in',
  sourceDocument: { type, id, code: 'DOC-1' },
});
const receipt = broughtBy('goods_receipt', receiptId);
const openRequest: WorklistRow = {
  ...readyRequestSample,
  requestId,
  item: line.item,
  lot: { code: line.lot?.code ?? '', quantity: line.onHand },
  state: 'ready',
};

/** Stock whose movements came from these documents, and the requests quality has for the receipt. */
function requestFor(
  movements: LedgerRow[],
  requests: WorklistRow[] = [],
  nextPageToken: string | null = null,
) {
  const ledger = { [line.stockKeyId]: movements };
  const quality = new MemoryQualityReadApi();
  quality.worklist = (query) =>
    Promise.resolve({
      rows: query.receiptId === receiptId ? requests : [],
      nextPageToken,
      countsByState: [],
    });
  const stock = new MemoryInventoryReadApi({ ...inventorySample, ledger });
  return findInspectionRequestId({ stock, quality }, line);
}

describe('the inspection request of a stock line', () => {
  it('#1766 TC4 is the one that moved the line to inspection', async () => {
    const movements = [broughtBy('inspection_request', requestId)];

    expect(await requestFor(movements)).toBe(requestId);
  });

  it('#1766 TC4 is the open request of the item on the goods receipt', async () => {
    const decided = { ...openRequest, requestId: otherRequestId, state: 'decided' as const };
    const ofOtherItem = {
      ...openRequest,
      requestId: otherRequestId,
      item: { ...line.item, id: receiptId },
    };

    expect(await requestFor([receipt], [decided, ofOtherItem, openRequest])).toBe(requestId);
  });

  it('#1766 TC4 is not one that took other stock away from the line', async () => {
    const takenAway: LedgerRow = {
      ...broughtBy('inspection_request', otherRequestId),
      direction: 'out',
    };

    expect(await requestFor([takenAway, receipt], [openRequest])).toBe(requestId);
  });

  it('#1766 TC4 is the one of its own lot when the receipt has more lots of the item', async () => {
    const ofOtherLot = {
      ...openRequest,
      requestId: otherRequestId,
      lot: { code: 'OTHER-LOT', quantity: line.onHand },
    };

    expect(await requestFor([receipt], [ofOtherLot, openRequest])).toBe(requestId);
  });

  it('#1766 TC4 is not guessed when the receipt has more requests than were read', async () => {
    expect(await requestFor([receipt], [openRequest], 'next')).toBeUndefined();
  });

  it('#1766 TC4 is not guessed when stock also came onto the line another way', async () => {
    const movements = [receipt, broughtBy('inspection_request', otherRequestId)];

    expect(await requestFor(movements, [openRequest])).toBeUndefined();
  });

  it('#1766 TC4 is not guessed when two requests could decide the line', async () => {
    const second = { ...openRequest, requestId: otherRequestId };

    expect(await requestFor([receipt], [openRequest, second])).toBeUndefined();
  });

  it('#1766 TC4 is unknown for stock that no receipt or request names', async () => {
    expect(
      await requestFor([{ ...movement, direction: 'in', sourceDocument: null }]),
    ).toBeUndefined();
  });
});
