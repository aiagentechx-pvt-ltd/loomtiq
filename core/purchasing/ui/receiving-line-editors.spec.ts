import { describe, expect, it, vi } from 'vitest';
import { createPurchasingReceivingSample, receivingSampleIds } from './purchasing-receiving-sample';
import { linesFromExpected } from './receiving-draft';
import type { ReceivingLineState } from './receiving-line';
import { lineEditors } from './receiving-line-editors';
import { rowKeyOf } from './receiving-lots';

/** Two lots of 50 of the sample's order line, which expects 100, and the editors of them. */
function twoLots() {
  const sample = createPurchasingReceivingSample();
  const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);
  const [line] = linesFromExpected(sample.expectedReceipt, orders, receivingSampleIds.location);
  if (!line) throw new Error('The sample has no line.');
  const first: ReceivingLineState = { ...line, lotPosition: 1, countedValue: '50' };
  const second: ReceivingLineState = { ...line, lotPosition: 2, countedValue: '50' };
  let lines = [first, second];
  const editors = lineEditors(
    lines,
    (update) => {
      lines = update(lines);
    },
    { setShortLifeRefusal: vi.fn(), setDiscrepancyRowKey: vi.fn() },
  );
  return { first, second, editors, linesNow: () => lines };
}

describe('editing an order line counted in two lots', () => {
  it('#2304 judges both lots by their sum when one is changed', () => {
    const { second, editors, linesNow } = twoLots();

    editors.updateLine({ ...second, countedValue: '30' });

    expect(linesNow()).toMatchObject([
      { countedValue: '50', toleranceResult: 'under', needsApproval: true },
      { countedValue: '30', toleranceResult: 'under', needsApproval: true },
    ]);
  });

  it.each(['49.', 'abc'])('#2304 judges a count of %s once it is a number', (typed) => {
    const { second, editors, linesNow } = twoLots();

    editors.updateLine({ ...second, countedValue: typed });

    expect(linesNow().map((line) => line.toleranceResult)).toEqual(['within', 'within']);
  });

  it('#2304 keeps the other lot when a discrepancy is added to one', () => {
    const { second, editors, linesNow } = twoLots();

    editors.addDiscrepancy(rowKeyOf(second), {
      kind: 'damaged',
      quantity: { value: '1', unit: 'PCS' },
      reasonCode: 'damage_in_transit',
      disposition: 'claim',
      note: null,
      photoFileIds: [],
    });

    expect(linesNow()).toMatchObject([
      { lotPosition: 1, discrepancies: [], toleranceResult: 'within' },
      { lotPosition: 2, discrepancies: [{ kind: 'damaged' }], toleranceResult: 'within' },
    ]);
  });
});
