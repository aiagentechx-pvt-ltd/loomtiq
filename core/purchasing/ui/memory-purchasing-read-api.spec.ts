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

describe('memory purchasing read api board filters', () => {
  it('PUR-T01e TC3 rejects stage with stages, and a window with dates', async () => {
    const api = new MemoryPurchasingReadApi([], BUSINESS_DATE);
    await expect(
      api.inboundBoard({
        pageSize: 50,
        stage: 'expected',
        stages: ['expected'],
      }),
    ).rejects.toThrow();
    await expect(
      api.inboundBoard({
        pageSize: 50,
        arrivalWindow: 'today',
        arrivalFrom: '2026-12-10',
      }),
    ).rejects.toThrow();
  });

  it('PUR-T01e TC3 stages filters by stage', async () => {
    const [sample] = purchasingSample;
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const rows = [
      rowAt(sample, { stage: 'expected', expectedArrivalDate: '2026-12-10' }),
      rowAt(sample, { stage: 'unloading', expectedArrivalDate: '2026-12-10' }),
      rowAt(sample, { stage: 'confirmed', expectedArrivalDate: '2026-12-10' }),
    ];
    const api = new MemoryPurchasingReadApi(rows, BUSINESS_DATE);
    const page = await api.inboundBoard({ pageSize: 50, stages: ['unloading'] });
    expect(page.rows.map((row) => row.stage)).toEqual(['unloading']);
  });

  it('PUR-T01e TC3 search finds by receipt, purchase order and supplier document, not supplier', async () => {
    const [sample] = purchasingSample;
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const byReceipt: InboundBoardRow = {
      ...sample,
      expectedReceiptNumber: 'ER-Search-One',
      purchaseOrderNumbers: ['PO-AAAA'],
      supplierDocumentRef: 'DOC-AAAA',
      supplier: { ...sample.supplier, name: 'Unique Supplier Name' },
    };
    const byOrder: InboundBoardRow = {
      ...sample,
      expectedReceiptId: sample.goodsReceiptId,
      expectedReceiptNumber: 'ER-Other',
      purchaseOrderNumbers: ['PO-Search-Two'],
      supplierDocumentRef: null,
    };
    const byDocument: InboundBoardRow = {
      ...sample,
      expectedReceiptId: sample.goodsReceiptId,
      expectedReceiptNumber: 'ER-Third',
      purchaseOrderNumbers: [],
      supplierDocumentRef: 'DOC-Search-Three',
    };
    const api = new MemoryPurchasingReadApi([byReceipt, byOrder, byDocument], BUSINESS_DATE);

    expect((await api.inboundBoard({ pageSize: 50, search: 'er-search-one' })).rows).toHaveLength(
      1,
    );
    expect(
      (await api.inboundBoard({ pageSize: 50, search: 'PO-Search-Two' })).rows[0]
        ?.purchaseOrderNumbers,
    ).toEqual(['PO-Search-Two']);
    expect(
      (await api.inboundBoard({ pageSize: 50, search: 'DOC-Search-Three' })).rows[0]
        ?.supplierDocumentRef,
    ).toBe('DOC-Search-Three');
    expect(
      (await api.inboundBoard({ pageSize: 50, search: 'Unique Supplier Name' })).rows,
    ).toHaveLength(0);
  });

  it('PUR-T01e TC3 arrival windows use the business date only', async () => {
    const [sample] = purchasingSample;
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const rows = [
      rowAt(sample, { stage: 'expected', expectedArrivalDate: '2026-12-09' }),
      rowAt(sample, { stage: 'expected', expectedArrivalDate: '2026-12-10' }),
      rowAt(sample, { stage: 'unloading', expectedArrivalDate: '2026-12-16' }),
      rowAt(sample, { stage: 'expected', expectedArrivalDate: '2026-12-17' }),
      rowAt(sample, { stage: 'unloading', expectedArrivalDate: '2026-12-08' }),
    ];
    const api = new MemoryPurchasingReadApi(rows, BUSINESS_DATE);

    const today = await api.inboundBoard({ pageSize: 50, arrivalWindow: 'today' });
    expect(today.rows.map((row) => row.expectedArrivalDate)).toEqual(['2026-12-10']);

    const nextWeek = await api.inboundBoard({ pageSize: 50, arrivalWindow: 'next_7_days' });
    expect(nextWeek.rows.map((row) => row.expectedArrivalDate).sort()).toEqual([
      '2026-12-10',
      '2026-12-16',
    ]);

    const overdue = await api.inboundBoard({ pageSize: 50, arrivalWindow: 'overdue' });
    expect(overdue.rows).toHaveLength(1);
    expect(overdue.rows[0]?.expectedArrivalDate).toBe('2026-12-09');
    expect(overdue.rows[0]?.stage).toBe('expected');
  });
});
