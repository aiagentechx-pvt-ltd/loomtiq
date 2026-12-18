import { describe, expect, it } from 'vitest';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import {
  decodeItemCursor,
  decodeLineNumberCursor,
  decodeLedgerCursor,
  decodeStockCursor,
  encodeItemCursor,
  encodeLineNumberCursor,
  encodeLedgerCursor,
  encodeStockCursor,
} from '../domain/page-cursor';

const sampleId = '019a0000-0000-7000-8000-000000000001';

describe('page cursors', () => {
  it('INV-T16 TC5 encodes and decodes a stock cursor', () => {
    expect(decodeStockCursor(encodeStockCursor(sampleId))).toBe(sampleId);
    expect(decodeStockCursor(undefined)).toBeUndefined();
  });

  it('INV-T16 TC5 encodes and decodes a ledger cursor', () => {
    const cursor = { postedAt: '2026-12-02T10:00:00.000Z', lineId: sampleId };
    expect(decodeLedgerCursor(encodeLedgerCursor(cursor))).toEqual(cursor);
    expect(decodeLedgerCursor(undefined)).toBeUndefined();
  });

  it('INV-T16 TC5 refuses a tampered stock page token', () => {
    try {
      decodeStockCursor('not-a-uuid-token');
      expect.fail('expected WRITE-001');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      expect(error).toMatchObject({
        code: WriteErrorCode.invalid,
        fields: [{ field: 'pageToken' }],
      });
    }
  });

  it('INV-T16 TC5 refuses a tampered ledger page token', () => {
    try {
      decodeLedgerCursor(Buffer.from('{"postedAt":"nope"}').toString('base64url'));
      expect.fail('expected WRITE-001');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      expect(error).toMatchObject({
        code: WriteErrorCode.invalid,
        fields: [{ field: 'pageToken' }],
      });
    }
  });

  it('INS-T02 TC3 encodes and decodes an item cursor', () => {
    const cursor = { code: 'ITEM-A', itemId: sampleId };
    expect(decodeItemCursor(encodeItemCursor(cursor))).toEqual(cursor);
    expect(decodeItemCursor(undefined)).toBeUndefined();
  });

  it('INS-T02 TC3 refuses a tampered item page token', () => {
    const tampered = Buffer.from('{"code":"ITEM-A","itemId":"nope"}').toString('base64url');
    for (const token of [tampered, 'not-json']) {
      try {
        decodeItemCursor(token);
        expect.fail('expected WRITE-001');
      } catch (error) {
        expect(error).toBeInstanceOf(WriteError);
        expect(error).toMatchObject({
          code: WriteErrorCode.invalid,
          fields: [{ field: 'pageToken' }],
        });
      }
    }
  });

  it('INV-MV02 TC8 encodes and decodes a line number cursor', () => {
    expect(decodeLineNumberCursor(encodeLineNumberCursor(50))).toBe(50);
    expect(decodeLineNumberCursor(undefined)).toBeUndefined();
  });

  it.each(['0', '-3', '1.5', '1e3', 'abc', '', '2147483648', '99999999999999999999'])(
    'INV-MV02 TC8 refuses the line number page token %j',
    (text) => {
      expect(() => decodeLineNumberCursor(Buffer.from(text).toString('base64url'))).toThrowError(
        expect.objectContaining({
          code: WriteErrorCode.invalid,
          fields: [{ field: 'pageToken', message: expect.any(String) }],
        }),
      );
    },
  );
});
