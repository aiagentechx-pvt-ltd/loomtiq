import { describe, expect, it } from 'vitest';
import { subtractDecimal } from '@loomtiq/decimal';
import { stockCountLimits, stockCountSheetSchema, type StockCountReview } from '@loomtiq/contracts';
import { InventoryCommandFailure } from './http-inventory-command-api';
import { MemoryStockCountApi } from './memory-stock-count-api';
import {
  buildStockCount,
  stockCountSample,
  stockCountSampleId,
  type StockCountSample,
} from './stock-count-sample';

const [counting, review, posted] = stockCountSample.counts;
const countingId = counting?.stockCountId ?? '';
const reviewId = review?.stockCountId ?? '';
const postedId = posted?.stockCountId ?? '';
const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const businessDate = '2026-12-11';
const envelope = { commandId, businessDate };
const pieces = (value: string) => ({ value, unit: 'PCE' });

async function refusalOf(attempt: Promise<unknown>) {
  const error = await attempt.then(
    () => null,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(InventoryCommandFailure);
  return error;
}

/** A count in review with this many lines, each counted one piece short. */
function reviewSampleWith(variances: number, unchanged: number): StockCountSample {
  const template = review?.lines[0];
  if (!template) {
    throw new Error('The sample has no review line to copy.');
  }
  const line = (position: number, counted: string): StockCountReview['lines'][number] => ({
    ...template,
    countLineId: stockCountSampleId('line', position),
    lineNo: position,
    expected: pieces('5'),
    counted: pieces(counted),
    variance: { value: subtractDecimal(counted, '5'), unit: 'PCE' },
  });
  const lines = [
    ...Array.from({ length: variances }, (_, position) => line(position + 1, '4')),
    ...Array.from({ length: unchanged }, (_, position) => line(variances + position + 1, '5')),
  ];
  const count = buildStockCount(1, { state: 'review', blind: false, places: [] }, lines);
  return { ...stockCountSample, counts: [count], stock: [] };
}

describe('memory stock count api', () => {
  it('CNT-T08 TC3 moves a count through open, record, finish and post', async () => {
    const api = new MemoryStockCountApi();
    const opened = await api.open({
      ...envelope,
      locationIds: [stockCountSampleId('place', 4)],
      itemIds: [],
      blind: false,
    });
    expect(opened).toMatchObject({ number: 'CNT-00004', lineCount: 1 });
    const sheet = await api.sheet(opened.stockCountId);
    const countLineId = sheet?.lines[0]?.countLineId ?? '';
    expect(sheet).toMatchObject({ state: 'counting', countedLineCount: 0 });

    const recorded = await api.record({
      ...envelope,
      stockCountId: opened.stockCountId,
      lines: [{ countLineId, counted: pieces('4') }],
    });
    expect(recorded.version).toBe(2);
    expect((await api.review(opened.stockCountId)).lines[0]?.variance).toEqual({
      value: '-2',
      unit: 'PCE',
    });

    const finished = await api.finish({
      ...envelope,
      stockCountId: opened.stockCountId,
      expectedVersion: recorded.version,
    });
    expect(finished.state).toBe('review');
    const result = await api.post({
      ...envelope,
      stockCountId: opened.stockCountId,
      expectedVersion: finished.version,
    });
    expect(result).toMatchObject({ state: 'posted' });
    expect(result.movementIds).toHaveLength(1);
    const after = await api.review(opened.stockCountId);
    expect(after).toMatchObject({ postedOn: businessDate, postedMovementIds: result.movementIds });
  });

  it('CNT-T08 TC3 posts one movement per 500 variance lines and none when every line matched', async () => {
    const limit = stockCountLimits.adjustmentLinesMax;
    const many = new MemoryStockCountApi(reviewSampleWith(limit + 1, 2));
    const manyId = stockCountSampleId('count', 1);
    const batched = await many.post({ ...envelope, stockCountId: manyId, expectedVersion: 1 });
    expect(batched.movementIds).toHaveLength(2);

    const matched = new MemoryStockCountApi(reviewSampleWith(0, 3));
    const none = await matched.post({ ...envelope, stockCountId: manyId, expectedVersion: 1 });
    expect(none).toMatchObject({ state: 'posted', movementIds: [] });
  });

  it('CNT-T08 TC3 refuses recording on a count in review', async () => {
    const api = new MemoryStockCountApi();
    const refused = await refusalOf(
      api.record({
        ...envelope,
        stockCountId: reviewId,
        lines: [{ countLineId: review?.lines[0]?.countLineId ?? '', counted: pieces('1') }],
      }),
    );
    expect(refused).toMatchObject({ code: 'count_state_not_allowed', field: 'stockCountId' });
  });

  it('CNT-T08 TC3 refuses finishing, posting and cancelling a count that is not in a state for it', async () => {
    const api = new MemoryStockCountApi();
    const command = { ...envelope, expectedVersion: 1 };
    await refusalOf(api.finish({ ...command, stockCountId: reviewId }));
    await refusalOf(api.post({ ...command, stockCountId: countingId }));
    await refusalOf(api.cancel({ ...command, stockCountId: postedId, reasonCode: 'scope_wrong' }));
  });

  it('CNT-T08 TC3 refuses finishing while a line is uncounted', async () => {
    const refused = await refusalOf(
      new MemoryStockCountApi().finish({
        ...envelope,
        stockCountId: countingId,
        expectedVersion: 1,
      }),
    );
    expect(refused).toMatchObject({ code: 'count_lines_uncounted' });
  });

  it('CNT-T08 TC3 hides the expected quantity on a blind sheet and shows it in the review', async () => {
    const api = new MemoryStockCountApi();
    const sheet = await api.sheet(countingId);
    expect(stockCountSheetSchema.safeParse(sheet).success).toBe(true);
    expect(sheet?.lines.map((line) => line.expected)).toEqual([null, null]);
    expect((await api.review(countingId)).lines[0]?.expected).toEqual(pieces('10'));
    expect((await api.sheet(reviewId))?.lines[0]?.expected).toEqual(pieces('8'));
  });

  it('CNT-T08 TC3 lists counts by state and returns null for an unknown sheet', async () => {
    const api = new MemoryStockCountApi();
    const page = await api.counts({ state: 'posted', pageSize: 10 });
    expect(page.rows.map((row) => row.number)).toEqual(['CNT-00003']);
    expect(await api.sheet('missing')).toBeNull();
  });

  it('CNT-T08 TC3 refuses opening on a place another count holds, or with no stock', async () => {
    const api = new MemoryStockCountApi();
    const open = { ...envelope, itemIds: [], blind: false };
    const overlap = await refusalOf(
      api.open({ ...open, locationIds: [stockCountSampleId('place', 1)] }),
    );
    expect(overlap).toMatchObject({ code: 'count_scope_overlap' });
    const empty = await refusalOf(
      api.open({ ...open, locationIds: [stockCountSampleId('place', 9)] }),
    );
    expect(empty).toMatchObject({ code: 'count_scope_empty' });
  });

  it('#1278 TC4 a list row shows its finish time and variance only once counting is finished', async () => {
    const api = new MemoryStockCountApi();
    const { stockCountId } = await api.open({
      ...envelope,
      locationIds: [stockCountSampleId('place', 4)],
      itemIds: [],
      blind: true,
    });
    await api.cancel({
      ...envelope,
      stockCountId,
      expectedVersion: 1,
      reasonCode: 'entered_in_error',
    });

    const { rows } = await api.counts({ pageSize: 50 });

    const finishedAt = expect.any(String);
    expect(rows.map((row) => [row.state, row.finishedAt, row.varianceLineCount]).sort()).toEqual([
      ['cancelled', null, null],
      ['counting', null, null],
      ['posted', finishedAt, 1],
      ['review', finishedAt, 1],
    ]);
  });
});
