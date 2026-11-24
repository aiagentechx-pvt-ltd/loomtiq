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
});
