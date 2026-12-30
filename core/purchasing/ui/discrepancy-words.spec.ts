import { describe, expect, it } from 'vitest';
import { translate } from '@loomtiq/ui/shell';
import { removedDiscrepanciesText } from './discrepancy-words';

const removed = {
  orderNumber: 'PO-0001',
  orderLineNumber: 2,
  kind: 'damaged',
  quantity: { value: '2', unit: 'KG' },
  reasonCode: 'broken',
  disposition: 'return',
};

describe('removed discrepancies in the history', () => {
  it('#2392 TC3 words each one with its order line, quantity, decision and reason', () => {
    const stored = JSON.stringify([removed, { ...removed, kind: 'excess', orderLineNumber: 3 }]);

    expect(removedDiscrepanciesText(stored, translate)).toBe(
      'PO-0001, line 2: Damaged · 2 KG · Return (broken); PO-0001, line 3: Excess · 2 KG · Return (broken)',
    );
  });

  it('#2399 TC5 shows a dash for an order line the saver cannot see', () => {
    const stored = JSON.stringify([{ ...removed, orderNumber: null, orderLineNumber: null }]);

    expect(removedDiscrepanciesText(stored, translate)).toBe(
      '—, line —: Damaged · 2 KG · Return (broken)',
    );
  });

  it.each(['PO-0001 line 2: damaged 2 KG, broken, return', '[{"kind":"damaged"}]'])(
    '#2392 TC3 shows a stored text of another form as it is: %s',
    (stored) => {
      expect(removedDiscrepanciesText(stored, translate)).toBe(stored);
    },
  );
});
