import { randomBytes } from 'node:crypto';
import { openSeal, safeEqual, seal } from '../src/seal';

describe('seal', () => {
  const key = randomBytes(32);

  it('round-trips a payload and rejects a modified cookie', () => {
    const sealed = seal({ sessionId: 'abc', tenantId: 'def' }, key);
    expect(openSeal(sealed, key)).toEqual({ sessionId: 'abc', tenantId: 'def' });
    const flipped = `${sealed.slice(0, -2)}aa`;
    expect(() => openSeal(flipped, key)).toThrow();
    expect(safeEqual('state', 'state')).toBe(true);
    expect(safeEqual('state', 'other')).toBe(false);
  });

  it('#145 TC1 refuses a sealed value whose tag is cut to 8 bytes', () => {
    const bytes = Buffer.from(seal({ sessionId: 'abc' }, key), 'base64url');
    const cutTag = Buffer.concat([bytes.subarray(0, 20), bytes.subarray(28)]);
    expect(() => openSeal(cutTag.toString('base64url'), key)).toThrow();
  });

  it('#145 TC2 still opens a normal sealed value', () => {
    expect(openSeal(seal({ sessionId: 'abc' }, key), key)).toEqual({ sessionId: 'abc' });
  });
});
