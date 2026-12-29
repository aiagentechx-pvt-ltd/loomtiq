import { describe, expect, it } from 'vitest';
import { inboundBoardRowSchema, inboundStages, type InboundBoardRow } from '@loomtiq/contracts';
import { noInboundFilters } from './inbound-filters';
import { boardQuery, type InboundTabKey } from './inbound-tabs';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { MemoryPurchasingReadApi } from './memory-purchasing-read-api';
import {
  purchaseOrderSample,
  purchasingSample,
  purchasingSampleBusinessDate,
} from './purchasing-sample';
import { receivingSamplePeople } from './purchasing-receiving-sample';

const BUSINESS_DATE = '2026-12-10';

function rowAt(
  sample: InboundBoardRow,
  patch: Pick<InboundBoardRow, 'stage' | 'expectedArrivalDate'>,
): InboundBoardRow {
  return {
    ...sample,
    ...patch,
    isLate: false,
    arrivedAt: null,
    receivingStartedAt: null,
    confirmedAt: null,
    discrepancyCount: 0,
  };
}

/** Every row the fake's board returns for a tab with no filters, paging through the results. */
async function allTabRows(
  api: MemoryPurchasingReadApi,
  tab: InboundTabKey,
): Promise<InboundBoardRow[]> {
  const found: InboundBoardRow[] = [];
  let pageToken: string | undefined;
  do {
    const page = await api.inboundBoard(boardQuery(tab, noInboundFilters, pageToken));
    found.push(...page.rows);
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken !== undefined);
  return found;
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
      openGoodsReceipts: 1,
      openWithDiscrepancies: 0,
      unloadingAverageMinutes: null,
      activeTotal: 4,
      nextSevenDaysTotal: 2,
    });
  });

  it('#746 TC1 the sample carries the new fields and every stage', () => {
    expect(new Set(purchasingSample.map((row) => row.stage))).toEqual(new Set(inboundStages));
    for (const row of purchasingSample) {
      expect(inboundBoardRowSchema.parse(row)).toEqual(row);
      expect(row.confirmedAt === null).toBe(
        row.stage !== 'confirmed' && row.stage !== 'part_received',
      );
      expect(row.discrepancyCount > 0 ? row.stage !== 'expected' : true).toBe(true);
    }
    expect(purchasingSample.some((row) => row.discrepancyCount > 0)).toBe(true);
  });

  it('#746 TC1 a non-expected row with an expected receipt has arrivedAt', () => {
    const arrived = purchasingSample.filter(
      (row) => row.stage !== 'expected' && row.expectedReceiptId !== null,
    );
    expect(arrived.length).toBeGreaterThan(0);
    expect(arrived.every((row) => row.arrivedAt !== null)).toBe(true);
    expect(purchasingSample.some((row) => row.stage === 'expected' && row.arrivedAt !== null)).toBe(
      true,
    );
  });

  it('#746 TC1 rows without an expected receipt have arrivedAt null', () => {
    const withoutReceipt = purchasingSample.filter((row) => row.expectedReceiptId === null);
    expect(withoutReceipt.length).toBeGreaterThan(0);
    expect(withoutReceipt.every((row) => row.arrivedAt === null)).toBe(true);
  });

  it('#2112 TC6 fills what is still expected on the part-received row alone', async () => {
    const { rows } = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 50 });
    const nothing = {
      stillExpectedLineCount: 0,
      stillExpectedPackageCount: 0,
      stillExpectedSince: null,
    };

    for (const row of rows.map((sampled) => inboundBoardRowSchema.parse(sampled))) {
      expect(row).toMatchObject(
        row.stage === 'part_received'
          ? {
              stillExpectedLineCount: 2,
              stillExpectedPackageCount: 3,
              stillExpectedSince: '2026-12-08',
            }
          : nothing,
      );
    }
    expect(rows.filter((row) => row.stage === 'part_received')).toHaveLength(1);
  });

  it('#746 TC1 no sample instant is after the sample business date', () => {
    for (const row of purchasingSample) {
      for (const instant of [row.arrivedAt, row.receivingStartedAt, row.confirmedAt]) {
        expect(instant === null || instant.slice(0, 10) < purchasingSampleBusinessDate).toBe(true);
      }
      if (row.arrivedAt !== null && row.receivingStartedAt !== null) {
        expect(row.arrivedAt < row.receivingStartedAt).toBe(true);
      }
      if (row.receivingStartedAt !== null && row.confirmedAt !== null) {
        expect(row.receivingStartedAt < row.confirmedAt).toBe(true);
      }
    }
  });

  it('#746 TC2 counts live drafts, drafts with discrepancies and the tab totals like the board', async () => {
    const [sample] = purchasingSample;
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const draft = (
      stage: InboundBoardRow['stage'],
      expectedArrivalDate: string,
      discrepancyCount: number,
    ) => ({
      ...rowAt(sample, { stage, expectedArrivalDate }),
      discrepancyCount,
    });
    const rows = [
      draft('unloading', '2026-12-30', 2),
      draft('in_review', '2026-12-30', 1),
      draft('in_review', '2026-12-30', 0),
      draft('confirmed', '2026-12-30', 3),
      draft('unloading', '2026-12-12', 0),
      draft('in_review', '2026-12-13', 0),
      draft('confirmed', '2026-12-12', 0),
      rowAt(sample, { stage: 'expected', expectedArrivalDate: '2026-12-12' }),
    ];
    const api = new MemoryPurchasingReadApi(rows, BUSINESS_DATE);
    const summary = await api.inboundSummary();
    const activeRows = await allTabRows(api, 'active');
    const nextSevenDaysRows = await allTabRows(api, 'next_7_days');
    expect(summary.activeTotal).toBe(activeRows.length);
    expect(summary.nextSevenDaysTotal).toBe(nextSevenDaysRows.length);
    expect(summary).toMatchObject({
      openGoodsReceipts: 5,
      openWithDiscrepancies: 2,
      activeTotal: 6,
      nextSevenDaysTotal: 3,
    });
  });

  it('#746 TC2 averages whole minutes unloading, rounded down, and is null without a clock', async () => {
    const [sample] = purchasingSample;
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const since = (stage: InboundBoardRow['stage'], startedAt: string): InboundBoardRow => ({
      ...rowAt(sample, { stage, expectedArrivalDate: '2026-12-10' }),
      receivingStartedAt: startedAt,
    });
    const rows = [
      since('unloading', '2026-12-10T09:50:00.000Z'),
      since('unloading', '2026-12-10T09:29:00.000Z'),
      since('in_review', '2026-12-10T01:00:00.000Z'),
    ];
    const now = new Date('2026-12-10T10:00:00.000Z');
    const withClock = new MemoryPurchasingReadApi(rows, BUSINESS_DATE, [], now);
    await expect(withClock.inboundSummary()).resolves.toMatchObject({
      unloadingAverageMinutes: 20,
    });
    const noClock = new MemoryPurchasingReadApi(rows, BUSINESS_DATE, []);
    await expect(noClock.inboundSummary()).resolves.toMatchObject({
      unloadingAverageMinutes: null,
    });
    const noneUnloading = new MemoryPurchasingReadApi([], BUSINESS_DATE, [], now);
    await expect(noneUnloading.inboundSummary()).resolves.toMatchObject({
      unloadingAverageMinutes: null,
    });
  });

  it('#746 TC2 a start after the clock counts as zero minutes and does not lower the others', async () => {
    const [sample] = purchasingSample;
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const unloadingSince = (startedAt: string): InboundBoardRow => ({
      ...rowAt(sample, { stage: 'unloading', expectedArrivalDate: '2026-12-10' }),
      receivingStartedAt: startedAt,
    });
    const rows = [
      unloadingSince('2026-12-10T09:40:00.000Z'),
      unloadingSince('2026-12-10T10:05:00.000Z'),
    ];
    const now = new Date('2026-12-10T10:00:00.000Z');
    const api = new MemoryPurchasingReadApi(rows, BUSINESS_DATE, [], now);
    await expect(api.inboundSummary()).resolves.toMatchObject({ unloadingAverageMinutes: 10 });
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

describe('memory purchase order list', () => {
  it('#291 TC2 filters by status, pages, and matches search', async () => {
    const read = new MemoryPurchasingReadApi();
    const confirmed = await read.purchaseOrders({ pageSize: 50, status: 'confirmed' });
    expect(confirmed.rows.length).toBeGreaterThan(0);
    expect(confirmed.rows.every((row) => row.status === 'confirmed')).toBe(true);

    const firstPage = await read.purchaseOrders({ pageSize: 5 });
    expect(firstPage.rows).toHaveLength(5);
    expect(firstPage.nextPageToken).toBe('5');

    const numbered = purchaseOrderSample.find((row) => row.number !== null);
    if (!numbered?.number) throw new Error('The sample has no numbered order.');
    const found = await read.purchaseOrders({ pageSize: 50, search: numbered.number });
    expect(found.rows.some((row) => row.id === numbered.id)).toBe(true);

    const withSource = purchaseOrderSample.find((row) => row.source !== null);
    if (!withSource?.source) throw new Error('The sample has no order with a source.');
    const byExternal = await read.purchaseOrders({
      pageSize: 50,
      search: withSource.source.externalId,
    });
    expect(byExternal.rows.some((row) => row.id === withSource.id)).toBe(true);

    await expect(
      read.purchaseOrders({ pageSize: 50, receiptProgress: 'not_received' }),
    ).rejects.toThrow(/not supported yet/i);
  });
});
