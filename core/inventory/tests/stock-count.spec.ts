import fc from 'fast-check';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import { stockCountLimits, stockCountStates } from '@loomtiq/contracts';
import { countVariance, splitIntoBatches, stockCountAllows } from '../domain/stock-count';

const COUNT_ACTIONS = ['record', 'finish', 'post', 'cancel'] as const;

function allowedByTable(state: string, action: string): boolean {
  if (action === 'record' || action === 'finish') {
    return state === 'counting';
  }
  if (action === 'post') {
    return state === 'review';
  }
  if (action === 'cancel') {
    return state === 'counting' || state === 'review';
  }
  return false;
}

const decimalArbitrary = fc
  .tuple(fc.integer({ min: 0, max: 99999 }), fc.integer({ min: 0, max: 999999 }))
  .map(([whole, fractionDigits]) => {
    const fraction = String(fractionDigits).padStart(6, '0').replace(/0+$/, '');
    if (fraction.length === 0) {
      return String(whole);
    }
    return `${whole}.${fraction}`;
  });

describe('stock count progress', () => {
  it('CNT-T04 TC10 variance of expected 10 and counted 9.5 is "-0.5", and expected plus variance equals counted', () => {
    expect(countVariance('10', '9.5')).toBe('-0.5');
    fc.assert(
      fc.property(decimalArbitrary, decimalArbitrary, (expectedBase, countedBase) => {
        const variance = countVariance(expectedBase, countedBase);
        return compareDecimal(addDecimal(expectedBase, variance), countedBase) === 0;
      }),
    );
  });

  it('CNT-T04 TC11 stockCountAllows matches the state and action table', () => {
    for (const state of stockCountStates) {
      for (const action of COUNT_ACTIONS) {
        expect(stockCountAllows(state, action)).toBe(allowedByTable(state, action));
      }
    }
  });

  it('CNT-T05 TC13 splitIntoBatches gives batches of at most 500 in key order, none for no lines, and every line once', () => {
    expect(splitIntoBatches([], stockCountLimits.adjustmentLinesMax)).toEqual([]);
    fc.assert(
      fc.property(fc.uniqueArray(fc.uuid(), { minLength: 0, maxLength: 1200 }), (stockKeyIds) => {
        const lines = stockKeyIds.map((stockKeyId) => ({ stockKeyId }));
        const batches = splitIntoBatches(lines, stockCountLimits.adjustmentLinesMax);
        const flat = batches.flat();
        const ordered = [...stockKeyIds].sort((left, right) => left.localeCompare(right));
        const everyBatchFits = batches.every(
          (batch) => batch.length > 0 && batch.length <= stockCountLimits.adjustmentLinesMax,
        );
        return (
          (stockKeyIds.length === 0 ? batches.length === 0 : everyBatchFits) &&
          flat.map((line) => line.stockKeyId).join(' ') === ordered.join(' ') &&
          new Set(flat.map((line) => line.stockKeyId)).size === stockKeyIds.length
        );
      }),
    );
  });
});
