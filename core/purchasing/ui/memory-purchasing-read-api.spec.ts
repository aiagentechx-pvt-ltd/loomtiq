import { describe, expect, it } from 'vitest';
import type { InboundBoardRow } from '@loomtiq/contracts';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { MemoryPurchasingReadApi } from './memory-purchasing-read-api';
import { purchasingSample, purchasingSampleBusinessDate } from './purchasing-sample';
import { receivingSamplePeople } from './purchasing-receiving-sample';

const BUSINESS_DATE = '2026-12-10';

function rowAt(
  sample: InboundBoardRow,
  patch: Pick<InboundBoardRow, 'stage' | 'expectedArrivalDate'>,
): InboundBoardRow {
  return { ...sample, ...patch, isLate: false, receivingStartedAt: null };
}

describe('memory purchasing read api summary', () => {
  it('PUR-T01d TC2 counts expected today, overdue and unloading for a fixed business date', async () => {
    const [sample] = purchasingSample;
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const rows = [
      rowAt(sample, { stage: 'expected', expectedArrivalDate: '2026-12-10' }),
      rowAt(sample, { stage: 'expected', expectedArrivalDate: '2026-12-09' }),
      rowAt(sample, { stage: 'expected', expectedArrivalDate: '2026-12-11' }),
      rowAt(sample, { stage: 'unloading', expectedArrivalDate: '2026-12-09' }),
      rowAt(sample, { stage: 'confirmed', expectedArrivalDate: '2026-12-09' }),
    ];
    const api = new MemoryPurchasingReadApi(rows, BUSINESS_DATE);
    await expect(api.inboundSummary()).resolves.toEqual({
      expectedToday: 1,
      overdue: 1,
      unloading: 1,
      businessDate: BUSINESS_DATE,
    });
  });

  it('PUR-T01d TC2 MemoryPurchasingApi.inboundSummary matches its board', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    const board = new MemoryPurchasingReadApi();
    await expect(api.inboundSummary()).resolves.toEqual(await board.inboundSummary());
  });

  it('PUR-T01d TC3 marks late only expected rows dated before the sample business date', () => {
    for (const row of purchasingSample) {
      const shouldBeLate =
        row.stage === 'expected' &&
        row.expectedArrivalDate !== null &&
        row.expectedArrivalDate < purchasingSampleBusinessDate;
      expect(row.isLate).toBe(shouldBeLate);
    }
  });
});
