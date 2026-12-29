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
  const keepPhotos = vi.fn();
  /** The editors of the lines as they are now, as each render makes them. */
  const editorsNow = () =>
    lineEditors(
      lines,
      (update) => {
        lines = update(lines);
      },
      { setShortLifeRefusal: vi.fn(), setDiscrepancyRowKey: vi.fn(), keepPhotos },
    );
  return { first, second, editors: editorsNow(), editorsNow, linesNow: () => lines, keepPhotos };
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

  const discrepancyOf = (kind: 'short' | 'damaged', value: string) => ({
    kind,
    quantity: { value, unit: 'PCS' },
    reasonCode: 'damage_in_transit',
    disposition: kind === 'short' ? ('keep_open' as const) : ('claim' as const),
    note: null,
    photoFileIds: [`photo-of-${kind}`],
  });

  it('#2373 TC1 judges both lots again when a quantity kept open is removed', () => {
    const { first, editorsNow, linesNow } = twoLots();
    editorsNow().updateLine({
      ...first,
      countedValue: '30',
      discrepancies: [discrepancyOf('short', '20')],
    });
    expect(linesNow().map((line) => line.toleranceResult)).toEqual(['within', 'within']);

    editorsNow().removeDiscrepancy(rowKeyOf(first), 0);

    expect(linesNow()).toMatchObject([
      { discrepancies: [], toleranceResult: 'under' },
      { discrepancies: [], toleranceResult: 'under' },
    ]);
  });

  it('#2373 TC2 keeps the other discrepancy of the line as it was', () => {
    const { first, editorsNow, linesNow, keepPhotos } = twoLots();
    const damaged = discrepancyOf('damaged', '2');
    editorsNow().updateLine({ ...first, discrepancies: [discrepancyOf('short', '20'), damaged] });

    editorsNow().removeDiscrepancy(rowKeyOf(first), 0);

    expect(linesNow()[0]?.discrepancies).toEqual([damaged]);
    expect(keepPhotos).toHaveBeenCalledExactlyOnceWith(['photo-of-short']);
  });

  it('#2386 TC3 asks for a second person while 6 of 100 are damaged over both lots', () => {
    const { first, second, editorsNow, linesNow } = twoLots();
    editorsNow().updateLine({ ...first, discrepancies: [discrepancyOf('damaged', '3')] });
    expect(linesNow().map((line) => line.needsApproval)).toEqual([false, false]);

    editorsNow().addDiscrepancy(rowKeyOf(second), discrepancyOf('damaged', '3'));
    expect(linesNow().map((line) => line.needsApproval)).toEqual([true, true]);

    editorsNow().removeDiscrepancy(rowKeyOf(second), 0);
    expect(linesNow().map((line) => line.needsApproval)).toEqual([false, false]);
  });
});
