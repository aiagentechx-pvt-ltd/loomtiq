import { WriteError } from '@loomtiq/write';
import { decodeUnitCursor, encodeUnitCursor } from '../domain/unit-cursor';

const UNIT_ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';

function tokenOf(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function refusal(token: string): unknown {
  try {
    decodeUnitCursor(token);
  } catch (error) {
    return error instanceof WriteError ? error.toBody() : error;
  }
  return null;
}

describe('unit cursor', () => {
  it('PICK-06 TC7 a cursor reads back as it was written', () => {
    const cursor = { lowerCode: 'zone-a1', unitId: UNIT_ID };
    expect(decodeUnitCursor(encodeUnitCursor(cursor))).toEqual(cursor);
  });

  it('PICK-06 TC7 no token means the first page', () => {
    expect(decodeUnitCursor(undefined)).toBeUndefined();
  });

  it.each([
    ['text that is not a cursor', 'not-a-token'],
    ['a cursor without an id', tokenOf({ lowerCode: 'a' })],
    ['an id that is not a uuid', tokenOf({ lowerCode: 'a', unitId: 'abc' })],
    ['a code that is not text', tokenOf({ lowerCode: 7, unitId: UNIT_ID })],
    ['a code with a NUL character', tokenOf({ lowerCode: 'a\0b', unitId: UNIT_ID })],
    ['a code longer than any code', tokenOf({ lowerCode: 'a'.repeat(500), unitId: UNIT_ID })],
    ['a token longer than any cursor', 'a'.repeat(600)],
  ])('PICK-06 TC7 refuses %s, naming pageToken', (_label, token) => {
    expect(refusal(token)).toMatchObject({ fields: [{ field: 'pageToken' }] });
  });
});
