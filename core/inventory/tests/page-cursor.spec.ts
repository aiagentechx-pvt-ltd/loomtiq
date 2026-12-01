import { describe, expect, it } from 'vitest';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import {
  decodeLedgerCursor,
  decodeStockCursor,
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
});
