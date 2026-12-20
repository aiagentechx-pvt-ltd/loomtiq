import { describe, expect, it } from 'vitest';
import { buildDraftCommand, linesFromExpected, progressPercent } from './receiving-draft';
import { createPurchasingReceivingSample } from './purchasing-receiving-sample';
import { quantityDifference } from './receiving-tolerance';

describe('receiving line figures', () => {
  it('RCV-U6 TC3 gives 3.500 PCS for 96.500 counted of 100.000 expected', () => {
    expect(quantityDifference({ value: '100.000', unit: 'PCS' }, '96.500')).toEqual({
      value: '3.500',
      unit: 'PCS',
    });
  });

  it('RCV-U6 TC4 caps progress at 100 and counts a bad count as none', () => {
    expect(progressPercent('100.000', '35.000')).toBe(35);
    expect(progressPercent('100.000', '120.000')).toBe(100);
    expect(progressPercent('100.000', 'abc')).toBe(0);
    expect(progressPercent('100.000', '')).toBe(0);
  });

  it('RCV-U6 TC1 carries the purchase order number, line number and variant onto the line', () => {
    const sample = createPurchasingReceivingSample();
    const [expectedLine] = sample.expectedReceipt.lines;
    if (!expectedLine) throw new Error('The sample has no expected receipt line.');
    expectedLine.variant = { id: 'variant-1', code: 'NAVY', label: 'Navy' };
    const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);

    const [line] = linesFromExpected(sample.expectedReceipt, orders, 'location-1');

    expect(line).toMatchObject({
      purchaseOrderNumber: 'PO-0001',
      lineNumber: 1,
      variantLabel: 'Navy',
    });
  });

  it('RCV-U6 TC5 refuses a count that is not a quantity', () => {
    const sample = createPurchasingReceivingSample();
    const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);
    const lines = linesFromExpected(sample.expectedReceipt, orders, 'location-1').map((line) => ({
      ...line,
      countedValue: 'abc',
    }));

    const command = buildDraftCommand({
      lines,
      expected: sample.expectedReceipt,
      goodsReceiptId: null,
      version: null,
      commandId: '0199b2a0-7c31-7abc-8def-0a0000000001',
      invalidQuantity: 'Enter a valid counted quantity.',
      photoFileIds: [],
    });

    expect(command).toEqual({ error: 'Enter a valid counted quantity.' });
  });
});
