import { describe, expect, it } from 'vitest';
import { shelfLifeErrors } from '@loomtiq/contracts';
import { shortLifeRefusalOf } from './short-life-refusal';

const { code, message } = shelfLifeErrors.receiptLifeTooShort;

const lines = [
  { lineId: 'line-one', lineNumber: 1, item: { code: 'ITEM-001' } },
  { lineId: 'line-two', lineNumber: 2, item: { code: 'ITEM-002' } },
];
const refusedAt = (field: string, detail: string) => ({
  code,
  message,
  fields: [{ field, message: `${message} (${detail})` }],
});

describe('a confirm refused for short life', () => {
  it('#1555 TC3 names the line, its lot and the expiry date', () => {
    const failure = refusedAt('lines.1.shortLifeConfirmed', 'L-9, 2026-12-30, 5 days left');

    expect(shortLifeRefusalOf(failure, lines, ['line-one'])).toEqual({
      mayConfirm: true,
      acceptedLineIds: ['line-one'],
      lines: [
        {
          ...lines[1],
          lot: { code: 'L-9', expiryDate: '2026-12-30' },
          reason: `${message} (L-9, 2026-12-30, 5 days left)`,
        },
      ],
    });
  });

  it('#1555 TC3 reads a lot that expired some days ago', () => {
    const failure = refusedAt('lines.0.shortLifeConfirmed', 'B12(A), 2026-12-20, -5 days left');

    expect(shortLifeRefusalOf(failure, lines, [])?.lines[0]?.lot).toEqual({
      code: 'B12(A)',
      expiryDate: '2026-12-20',
    });
  });

  it('#1555 TC5 cannot be confirmed when the refusal is at the expiry date', () => {
    const failure = refusedAt('lines.0.lot.expiryDate', 'L-9, 2026-12-30, 5 days left');

    expect(shortLifeRefusalOf(failure, lines, [])?.mayConfirm).toBe(false);
  });

  it('#1555 TC3 keeps the sentence of the server when it names no lot', () => {
    const failure = { code, message, fields: [{ field: 'lines.0.shortLifeConfirmed', message }] };

    expect(shortLifeRefusalOf(failure, lines, [])?.lines[0]).toMatchObject({
      lot: null,
      reason: message,
    });
  });

  it('#1555 TC3 is not found in another refusal, nor in one that names no line', () => {
    const other = { code: 'lot_mismatch', message: 'Other.', fields: [] };

    expect(shortLifeRefusalOf(other, lines, [])).toBeNull();
    expect(shortLifeRefusalOf({ code, message }, lines, [])).toBeNull();
  });
});
