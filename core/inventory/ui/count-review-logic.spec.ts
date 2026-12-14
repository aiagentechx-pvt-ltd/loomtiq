import { describe, expect, it } from 'vitest';
import { buildStockCount, stockCountSampleId } from './stock-count-sample';
import { adjustmentBatchCount, lineNeedsReleaseHeldStock } from './count-review-logic';

const place = { id: stockCountSampleId('place', 1), code: 'STO-A1' };
const item = { id: stockCountSampleId('item', 1), code: 'item_a', name: 'Item A' };

describe('count review logic', () => {
  it('CNT-T11 TC2 marks a shortage larger than unreserved stock', () => {
    const review = buildStockCount(9, { state: 'review', blind: false, places: [place] }, [
      {
        countLineId: stockCountSampleId('line', 1),
        lineNo: 1,
        place,
        item,
        variant: null,
        status: 'available',
        statusReason: null,
        baseUnit: 'PCE',
        expected: { value: '10', unit: 'PCE' },
        counted: { value: '5', unit: 'PCE' },
        variance: { value: '-5', unit: 'PCE' },
        reserved: { value: '7', unit: 'PCE' },
        countedBy: null,
        countedAt: null,
      },
    ]);
    const line = review.lines[0];
    if (line === undefined) {
      throw new Error('The review has no line.');
    }
    expect(lineNeedsReleaseHeldStock(line)).toBe(true);
  });

  it('CNT-T11 TC5 counts adjustment batches of at most 500 lines', () => {
    expect(adjustmentBatchCount(1200)).toBe(3);
    expect(adjustmentBatchCount(500)).toBe(1);
    expect(adjustmentBatchCount(0)).toBe(0);
  });
});
