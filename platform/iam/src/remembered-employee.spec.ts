import { createRequestLimiter } from './public-sign-in.js';
import {
  decodeRemembered,
  encodeRemembered,
  readCookieValue,
  rememberedFrom,
} from './remembered-employee.js';

const SECRET = 'local-only-iam-secret-change-me-now';

describe('remembered employee cookie', () => {
  it('round-trips a code and a name', () => {
    const value = encodeRemembered({ code: 'EMP-1', name: 'Ada Lovelace' }, SECRET);
    expect(decodeRemembered(value, SECRET)).toEqual({ code: 'EMP-1', name: 'Ada Lovelace' });
  });

  it('ignores a forged cookie: no signature, a wrong signature, another key, or a changed payload', () => {
    const real = encodeRemembered({ code: 'EMP-1', name: 'Ada' }, SECRET);
    const forgedPayload = Buffer.from(JSON.stringify({ c: 'EMP-2', n: 'Eve' })).toString(
      'base64url',
    );
    const signature = real.split('.')[1] ?? '';
    for (const value of [
      forgedPayload,
      `${forgedPayload}.`,
      `${forgedPayload}.${signature}`,
      `${real.split('.')[0]}.AAAA`,
      `${real}.x`,
    ]) {
      expect(decodeRemembered(value, SECRET)).toBeNull();
    }
    expect(decodeRemembered(real, 'another-secret-another-secret-0000')).toBeNull();
  });

  it('refuses a value this code did not write', () => {
    for (const value of [null, '', 'not base64 json', Buffer.from('[]').toString('base64url')]) {
      expect(decodeRemembered(value, SECRET)).toBeNull();
    }
    const long = encodeRemembered({ code: 'x'.repeat(65), name: 'Ada' }, SECRET);
    expect(decodeRemembered(long, SECRET)).toBeNull();
    const badName = encodeRemembered({ code: 'A', name: 3 as unknown as string }, SECRET);
    expect(decodeRemembered(badName, SECRET)).toBeNull();
  });

  it('reads one cookie from a header and trims a long name', () => {
    expect(readCookieValue('a=1; lq_employee=abc; b=2', 'lq_employee')).toBe('abc');
    expect(readCookieValue('a=1', 'lq_employee')).toBeNull();
    expect(rememberedFrom('E', 'n'.repeat(500))?.name).toHaveLength(120);
    expect(rememberedFrom('E', '   ')).toBeNull();
  });
});

describe('request limiter', () => {
  it('allows the limit in a window, then refuses, then starts a new window', () => {
    const allow = createRequestLimiter({ limit: 2, windowMs: 1000 });
    expect([allow('a', 0), allow('a', 1), allow('a', 2)]).toEqual([true, true, false]);
    expect(allow('b', 3)).toBe(true);
    expect(allow('a', 1001)).toBe(true);
  });

  it('never holds more keys than its bound', () => {
    const allow = createRequestLimiter({ limit: 1, windowMs: 60_000, maxKeys: 3 });
    for (let i = 0; i < 10; i += 1) {
      expect(allow(`k${i}`, i)).toBe(true);
    }
    // The oldest were dropped, so the first key starts fresh.
    expect(allow('k0', 11)).toBe(true);
    // The newest is still counted.
    expect(allow('k9', 12)).toBe(false);
  });
});
