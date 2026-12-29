import { describe, expect, it } from 'vitest';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import {
  decodeIdCursor,
  decodeItemCursor,
  decodeLineNumberCursor,
  decodeLocationCursor,
  decodeMovementCursor,
  decodeLedgerCursor,
  decodeStockCursor,
  decodeStockGroupCursor,
  encodeIdCursor,
  encodeItemCursor,
  encodeLineNumberCursor,
  encodeLocationCursor,
  encodeMovementCursor,
  encodeLedgerCursor,
  encodeStockCursor,
  encodeStockGroupCursor,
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

describe('movement cursor', () => {
  it('INV-MV03 TC4 encodes and decodes a movement cursor', () => {
    const cursor = { postedAt: '2026-12-02T10:00:00.000Z', movementId: sampleId };
    expect(decodeMovementCursor(encodeMovementCursor(cursor))).toEqual(cursor);
    expect(decodeMovementCursor(undefined)).toBeUndefined();
  });

  it.each([
    'not-base64-json',
    '{"postedAt":"nope","movementId":"019a0000-0000-7000-8000-000000000001"}',
    '{"postedAt":"2026-12-02T10:00:00.000Z","movementId":"nope"}',
    '{"postedAt":"2026-12-02T10:00:00.000Z","movementId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}',
    '{"postedAt":"2026-02-30T10:00:00.000Z","movementId":"019a0000-0000-7000-8000-000000000001"}',
    '{"postedAt":"2026-12-02T10:00:00Z","movementId":"019a0000-0000-7000-8000-000000000001"}',
    '{"postedAt":"0000-01-01T00:00:00.000Z","movementId":"019a0000-0000-7000-8000-000000000001"}',
  ])('INV-MV03 TC4 refuses the movement page token %j', (text) => {
    expect(() => decodeMovementCursor(Buffer.from(text).toString('base64url'))).toThrowError(
      expect.objectContaining({
        code: WriteErrorCode.invalid,
        fields: [{ field: 'pageToken', message: expect.any(String) }],
      }),
    );
  });
});

const nulText = 'AB\u0000CD';
const dashes = '-'.repeat(36);
const hexWithoutDashes = 'a'.repeat(36);
const encodeText = (text: string) => Buffer.from(text).toString('base64url');
const encodeJson = (value: object) => encodeText(JSON.stringify(value));

const refusesPageToken = expect.objectContaining({
  code: WriteErrorCode.invalid,
  fields: [{ field: 'pageToken', message: expect.any(String) }],
});

const refusedIds = [
  ['36 dashes', dashes],
  ['36 hex digits without dashes', hexWithoutDashes],
  ['a number', '12345'],
] as const;

describe('strict cursors', () => {
  it.each(refusedIds)('#701 TC2 refuses a stock cursor with %s', (_name, id) => {
    expect(() => decodeStockCursor(encodeText(id))).toThrowError(refusesPageToken);
  });

  it.each(refusedIds)('#701 TC3 refuses a ledger cursor whose line id is %s', (_name, lineId) => {
    const token = encodeJson({ postedAt: '2026-12-02T10:00:00.000Z', lineId });
    expect(() => decodeLedgerCursor(token)).toThrowError(refusesPageToken);
  });

  it.each([
    ['not JSON', encodeText('not-json')],
    ['an array', encodeJson([])],
    ['a missing instant', encodeJson({ lineId: sampleId })],
    ['a date without a time', encodeJson({ postedAt: '2026-12-02', lineId: sampleId })],
    ['year 0000', encodeJson({ postedAt: '0000-01-01T00:00:00.000Z', lineId: sampleId })],
  ])('#701 TC3 refuses a ledger cursor that is %s', (_name, token) => {
    expect(() => decodeLedgerCursor(token)).toThrowError(refusesPageToken);
  });

  it.each(refusedIds)('#701 TC4 refuses an item cursor whose item id is %s', (_name, itemId) => {
    expect(() => decodeItemCursor(encodeJson({ code: 'ITEM-A', itemId }))).toThrowError(
      refusesPageToken,
    );
  });

  it.each([
    ['not JSON', encodeText('not-json')],
    ['a NUL in the code', encodeJson({ code: nulText, itemId: sampleId })],
    ['a code over the bound', encodeJson({ code: 'A'.repeat(101), itemId: sampleId })],
    ['a code that is a number', encodeJson({ code: 7, itemId: sampleId })],
  ])('#701 TC4 refuses an item cursor with %s', (_name, token) => {
    expect(() => decodeItemCursor(token)).toThrowError(refusesPageToken);
  });

  it.each([
    ['36 dashes', encodeJson({ path: 'A', locationId: dashes })],
    ['36 hex digits without dashes', encodeJson({ path: 'A', locationId: hexWithoutDashes })],
    ['not JSON', encodeText('not-json')],
    ['a NUL in the path', encodeJson({ path: nulText, locationId: sampleId })],
  ])('#701 TC5 refuses a location cursor with %s', (_name, token) => {
    expect(() => decodeLocationCursor(token)).toThrowError(refusesPageToken);
  });

  it.each([
    ['36 dashes', encodeJson({ postedAt: '2026-12-02T10:00:00.000Z', movementId: dashes })],
    ['not JSON', encodeText('not-json')],
  ])('#701 TC6 refuses a movement cursor with %s', (_name, token) => {
    expect(() => decodeMovementCursor(token)).toThrowError(refusesPageToken);
  });

  it.each([
    ['36 dashes', dashes],
    ['36 hex digits without dashes', hexWithoutDashes],
    ['not an id', 'nope'],
  ])('#701 TC7 refuses an id cursor with %s', (_name, id) => {
    expect(() => decodeIdCursor(encodeText(id))).toThrowError(refusesPageToken);
  });

  it('#701 TC5 encodes and decodes a location cursor', () => {
    const cursor = { path: 'A/B', locationId: sampleId };
    expect(decodeLocationCursor(encodeLocationCursor(cursor))).toEqual(cursor);
  });

  it('#701 TC7 encodes and decodes an id cursor', () => {
    expect(decodeIdCursor(encodeIdCursor(sampleId))).toBe(sampleId);
  });

  it('#1833 TC3 encodes and decodes a stock group cursor', () => {
    const cursor = { groupBy: 'item_lot' as const, key: 'ITEM\0' };
    expect(decodeStockGroupCursor(encodeStockGroupCursor(cursor))).toEqual(cursor);
    expect(decodeStockGroupCursor(undefined)).toBeUndefined();
  });

  it('#1833 TC3 takes back the key of a place with the longest path', () => {
    const cursor = { groupBy: 'place' as const, key: `${'ß'.repeat(400)}\0${sampleId}` };
    expect(decodeStockGroupCursor(encodeStockGroupCursor(cursor))).toEqual(cursor);
  });

  it('#1833 TC3 refuses a stock group cursor whose key is longer than any place gives', () => {
    const token = encodeStockGroupCursor({
      groupBy: 'place',
      key: `${'A'.repeat(401)}\0${sampleId}`,
    });
    expect(() => decodeStockGroupCursor(token)).toThrowError(refusesPageToken);
  });
});
