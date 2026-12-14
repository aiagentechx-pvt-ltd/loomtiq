import fc from 'fast-check';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import { stockCountStates } from '@loomtiq/contracts';
import { countVariance, stockCountAllows } from '../domain/stock-count';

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
});
