import * as nodeCrypto from 'node:crypto';
import {
  isKnownDevice,
  KNOWN_DEVICE_MAX_AGE_SECONDS,
  knownDeviceCookieAttributes,
  withKnownDevice,
} from './known-device.js';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, createHmac: vi.fn(actual.createHmac) };
});

const SECRET = 'local-only-iam-secret-change-me-now';
const NOW = new Date('2026-01-01T00:00:00Z');
const later = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000);

/** The keyed digest of an account, as `attemptKey` gives it. */
const accountOf = (name: string) => `digest-of-${name}`;

/** The cookie after a right password for `name` at `now`. */
const setFor = (cookieValue: string | undefined, name: string, now: Date) =>
  withKnownDevice({ secret: SECRET, cookieValue, accountKey: accountOf(name), now });

/** Whether the cookie is live for `name` at `now`. */
const knownFor = (cookieValue: string | null | undefined, name: string, now: Date) =>
  isKnownDevice({ secret: SECRET, cookieValue, accountKey: accountOf(name), now });

describe('#148 TC2 known device cookie', () => {
  it('recognises the account it was set for, and no other account', () => {
    const value = setFor(undefined, 'ada', NOW);
    expect(knownFor(value, 'ada', later(1))).toBe(true);
    expect(knownFor(value, 'eve', later(1))).toBe(false);
    const otherKey = isKnownDevice({
      secret: 'another-secret-another-secret-0000',
      cookieValue: value,
      accountKey: accountOf('ada'),
      now: later(1),
    });
    expect(otherKey).toBe(false);
  });

  it('does the same HMAC work for an account that exists and one that does not', () => {
    const value = setFor(setFor(undefined, 'bob', NOW), 'ada', NOW);
    const hmacCalls = (name: string): number => {
      vi.mocked(nodeCrypto.createHmac).mockClear();
      knownFor(value, name, later(1));
      return vi.mocked(nodeCrypto.createHmac).mock.calls.length;
    };
    const known = hmacCalls('ada');
    expect(known).toBeGreaterThan(0);
    expect(hmacCalls('nobody')).toBe(known);
  });

  it('ignores an expired entry', () => {
    expect(knownFor(setFor(undefined, 'ada', NOW), 'ada', later(91))).toBe(false);
  });

  it('ignores a tampered, truncated, oversized or malformed cookie without throwing', () => {
    const bytes = Buffer.from(setFor(undefined, 'ada', NOW), 'base64url');
    const flipped = Buffer.from(bytes);
    flipped[flipped.length - 1] = (flipped[flipped.length - 1] ?? 0) ^ 1;
    const extended = Buffer.from(bytes);
    extended.writeUInt32BE(extended.readUInt32BE(0) + 1000, 0);
    for (const bad of [
      flipped.toString('base64url'),
      extended.toString('base64url'),
      bytes.subarray(1).toString('base64url'),
      'x'.repeat(2000),
      Buffer.alloc(220).toString('base64url'),
      '!!not base64!!',
      '',
      null,
      undefined,
    ]) {
      expect(knownFor(bad, 'ada', later(1))).toBe(false);
    }
  });

  it('keeps ten entries at most, dropping the oldest, within the size cap', () => {
    let value = '';
    for (let i = 0; i < 12; i += 1) {
      value = setFor(value, `user-${i}`, later(i));
    }
    expect(value.length).toBeLessThanOrEqual(1024);
    expect(Buffer.from(value, 'base64url')).toHaveLength(200);
    expect(knownFor(value, 'user-0', later(12))).toBe(false);
    expect(knownFor(value, 'user-1', later(12))).toBe(false);
    expect(knownFor(value, 'user-2', later(12))).toBe(true);
    expect(knownFor(value, 'user-11', later(12))).toBe(true);
  });

  it('refreshes the account entry instead of adding a second one', () => {
    const second = setFor(setFor(undefined, 'ada', NOW), 'ada', later(30));
    expect(Buffer.from(second, 'base64url')).toHaveLength(20);
    expect(knownFor(second, 'ada', later(100))).toBe(true);
  });

  it('is HttpOnly, Lax, scoped to the sign-in route, and lives ninety days', () => {
    expect(knownDeviceCookieAttributes(true)).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      path: '/api/auth/sign-in/employee-code',
      secure: true,
      maxAge: KNOWN_DEVICE_MAX_AGE_SECONDS,
    });
    expect(KNOWN_DEVICE_MAX_AGE_SECONDS).toBe(7_776_000);
  });
});
