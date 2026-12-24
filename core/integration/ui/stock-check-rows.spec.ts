import { describe, expect, it } from 'vitest';
import { largestDifferenceFirst, matchedShare, type StockCheckRow } from './stock-check-rows';
import { stockCheckSample } from './stock-check-sample';

const { totals } = stockCheckSample;

describe('stock check rows', () => {
  it('#506 TC3 the largest difference comes first, one side alone counts whole, and two units come last', () => {
    const order = largestDifferenceFirst(stockCheckSample.rows).map(({ itemCode }) => itemCode);

    expect(order).toEqual(['item_e', 'item_f', 'item_c', 'item_a', 'item_b', 'item_d']);
  });

  it('#506 TC3 differences are compared as exact numbers', () => {
    const rowOf = (itemCode: string, value: string): StockCheckRow => ({
      itemCode,
      locationCode: 'LOC-A',
      here: { value, unit: 'KGM' },
      there: null,
      difference: null,
      result: 'only_here',
    });

    const order = largestDifferenceFirst([
      rowOf('smaller', '9007199254740993.1'),
      rowOf('larger', '9007199254740993.2'),
    ]).map(({ itemCode }) => itemCode);

    expect(order).toEqual(['larger', 'smaller']);
  });

  it('#506 TC3 the matched share is cut to one place, so a mismatch never reads as 100%', () => {
    expect(matchedShare({ ...totals, compared: 20_000, matched: 19_999 })).toBe('99.9');
    expect(matchedShare({ ...totals, compared: 4, matched: 4 })).toBe('100.0');
    expect(matchedShare({ ...totals, compared: 0, matched: 0 })).toBeNull();
  });
});
