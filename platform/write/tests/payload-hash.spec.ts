import { createHash } from 'node:crypto';
import { WriteError, WriteErrorCode, writeErrorMessage } from '../src/envelope';
import { payloadHash } from '../src/payload-hash';

describe('INV-T03 TC7 idempotency conflict envelope', () => {
  it('INV-T03 TC7 the code is idempotency_conflict, status 409, and toBody gives code and message', () => {
    const error = new WriteError(
      WriteErrorCode.idempotencyConflict,
      writeErrorMessage(WriteErrorCode.idempotencyConflict),
    );
    expect(error.code).toBe('idempotency_conflict');
    expect(error.status).toBe(409);
    expect(error.toBody()).toEqual({
      code: 'idempotency_conflict',
      message: 'This command id was already used with different content.',
    });
  });
});

describe('INV-T03 payload hash', () => {
  it('INV-T03 TC17 key order does not change the hash; array order does; a fixed object gives a fixed SHA-256 hex', () => {
    const first = payloadHash({ b: 1, a: { d: 2, c: 3 }, list: [1, 2] });
    const second = payloadHash({ list: [1, 2], a: { c: 3, d: 2 }, b: 1 });
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
    expect(payloadHash({ list: [2, 1], a: { c: 3, d: 2 }, b: 1 })).not.toBe(first);
    const canonical = '{"a":{"c":3,"d":2},"b":1,"list":[1,2]}';
    expect(first).toBe(createHash('sha256').update(canonical).digest('hex'));
  });

  it('INV-T03 TC18 Date, bigint, NaN and a function each throw naming the path; undefined equals missing', () => {
    expect(() => payloadHash({ when: new Date() })).toThrow(/when/);
    expect(() => payloadHash({ n: 1n })).toThrow(/n/);
    expect(() => payloadHash({ n: Number.NaN })).toThrow(/n/);
    expect(() => payloadHash({ f: () => 1 })).toThrow(/f/);
    expect(payloadHash({ a: 1, b: undefined })).toBe(payloadHash({ a: 1 }));
  });
});
