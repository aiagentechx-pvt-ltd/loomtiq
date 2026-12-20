import { describe, expect, it } from 'vitest';
import type { ExpectedReceiptDetail } from '@loomtiq/contracts';
import { createPurchasingReceivingSample } from './purchasing-receiving-sample';
import {
  expectedTotals,
  purchaseOrderLabel,
  receivingSubtitle,
  savedStampOf,
} from './receiving-header-facts';

const sampleReceipt = createPurchasingReceivingSample().expectedReceipt;
const sampleLine = sampleReceipt.lines[0];
if (!sampleLine) throw new Error('The receiving sample has no line.');

function receiptWith(
  quantities: { value: string; unit: string }[],
  orderNumber: string | null = 'PO-0001',
): ExpectedReceiptDetail {
  return {
    ...sampleReceipt,
    lines: quantities.map((quantity) => ({
      ...sampleLine,
      quantity,
      purchaseOrder: { ...sampleLine.purchaseOrder, number: orderNumber },
    })),
  };
}

const expectedText = (quantities: string) => `${quantities} expected`;

describe('receiving header facts', () => {
  it('RCV-U2 TC2 joins the order numbers and the expected totals', () => {
    expect(receivingSubtitle(receiptWith([{ value: '120', unit: 'NAR' }]), expectedText)).toBe(
      'PO-0001 · 120 articles expected',
    );
  });

  it('RCV-U2 TC2 leaves out a part with no data', () => {
    expect(receivingSubtitle(receiptWith([], null), expectedText)).toBe('');
    expect(receivingSubtitle(receiptWith([{ value: '5', unit: 'NAR' }], null), expectedText)).toBe(
      '5 articles expected',
    );
    expect(purchaseOrderLabel(receiptWith([{ value: '5', unit: 'NAR' }], null))).toBe('—');
  });

  it('RCV-U2 TC2 names an order once however many lines it has', () => {
    const receipt = receiptWith([
      { value: '1', unit: 'NAR' },
      { value: '2', unit: 'NAR' },
    ]);
    expect(purchaseOrderLabel(receipt)).toBe('PO-0001');
  });

  it('RCV-U2 TC3 adds each unit exactly and never across units', () => {
    const totals = expectedTotals(
      receiptWith([
        { value: '0.1', unit: 'KGM' },
        { value: '10', unit: 'NAR' },
        { value: '0.2', unit: 'KGM' },
      ]),
    );
    expect(totals).toEqual([
      { value: '0.3', unit: 'KGM' },
      { value: '10', unit: 'NAR' },
    ]);
  });

  it('RCV-U2 TC4 shows a save this session first, then the draft start, then nothing', () => {
    expect(savedStampOf('2026-12-20T10:42:00.000Z', '2026-12-20T09:00:00.000Z')).toEqual({
      key: 'purchasing.receiving.stamp.saved',
      at: '2026-12-20T10:42:00.000Z',
    });
    expect(savedStampOf(null, '2026-12-20T09:00:00.000Z')).toEqual({
      key: 'purchasing.receiving.stamp.started',
      at: '2026-12-20T09:00:00.000Z',
    });
    expect(savedStampOf(null, null)).toEqual({
      key: 'purchasing.receiving.stamp.none',
      at: null,
    });
  });
});
