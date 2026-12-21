import { decodeCursor, encodeCursor } from '../application/read-support';

const refusal = { code: 'WRITE-001', fields: [{ field: 'pageToken' }] };
const goodId = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

function decodeFailure(token: string): unknown {
  try {
    decodeCursor(token);
  } catch (error) {
    return error;
  }
  throw new Error(`The token "${token}" was accepted.`);
}

describe('purchasing page cursor', () => {
  it('#709 TC1 refuses 36 dashes', () => {
    expect(decodeFailure(encodeCursor('-'.repeat(36)))).toMatchObject(refusal);
  });

  it('#709 TC2 refuses 36 hex digits without dashes', () => {
    expect(decodeFailure(encodeCursor('a'.repeat(36)))).toMatchObject(refusal);
  });

  it('#709 TC3 refuses text that is not base64', () => {
    expect(decodeFailure('not base64 !!')).toMatchObject(refusal);
  });

  it('#709 TC4 refuses an empty token', () => {
    expect(decodeFailure('')).toMatchObject(refusal);
  });

  it('#709 TC4 passes a real id round trip and no token', () => {
    expect(decodeCursor(encodeCursor(goodId))).toBe(goodId);
    expect(decodeCursor(undefined)).toBeUndefined();
  });
});
