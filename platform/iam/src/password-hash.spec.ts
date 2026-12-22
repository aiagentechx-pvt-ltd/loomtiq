import { hashPassword as betterAuthHash } from 'better-auth/crypto';
import {
  checkCredential,
  configureHashPool,
  dummyHashes,
  HashPoolBusyError,
  hashPassword,
  needsRehash,
  observeHashChecks,
  SCRYPT_COST,
  verifyPassword,
} from './password-hash.js';

/** The lowest cost a stored hash may name. */
const small = { N: 16384, r: 8, p: 1, keyLength: 32 } as const;

/** Ten scrypt checks at the full cost take about five seconds on a shared CI runner. */
const FULL_COST_TEST_TIMEOUT_MS = 30_000;

describe('password hashing', () => {
  it('uses the OWASP scrypt cost: N=2^17, r=8, p=1', () => {
    expect(SCRYPT_COST).toMatchObject({ N: 2 ** 17, r: 8, p: 1 });
  });

  it('stores its own cost, and verifies the right password only', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash).toMatch(/^scrypt\$131072\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(await verifyPassword({ hash, password: 'correct horse' })).toBe(true);
    expect(await verifyPassword({ hash, password: 'wrong horse' })).toBe(false);
    expect(needsRehash(hash)).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('same', small)).not.toBe(await hashPassword('same', small));
  });

  it('verifies a hash made at another cost, by the cost it names', async () => {
    const hash = await hashPassword('older', small);
    expect(await verifyPassword({ hash, password: 'older' })).toBe(true);
    expect(await verifyPassword({ hash, password: 'newer' })).toBe(false);
    expect(needsRehash(hash)).toBe(true);
  });

  it('verifies a hash made by Better Auth at the old cost, and says it needs rehashing', async () => {
    const legacy = await betterAuthHash('legacy password');
    expect(legacy).not.toContain('$');
    expect(await verifyPassword({ hash: legacy, password: 'legacy password' })).toBe(true);
    expect(await verifyPassword({ hash: legacy, password: 'other' })).toBe(false);
    expect(needsRehash(legacy)).toBe(true);
  });

  it('refuses a malformed scrypt hash instead of throwing', async () => {
    expect(await verifyPassword({ hash: 'scrypt$x$8$1$00$00', password: 'a' })).toBe(false);
    expect(await verifyPassword({ hash: 'scrypt$16384$8$1$00', password: 'a' })).toBe(false);
    expect(await verifyPassword({ hash: 'not a hash at all', password: 'a' })).toBe(false);
  });

  it.each([
    ['N below the lowest', 'scrypt$8192$8$1'],
    ['N above the highest', 'scrypt$2097152$8$1'],
    ['N not a power of two', 'scrypt$20000$8$1'],
    ['r too large', 'scrypt$16384$64$1'],
    ['p too large', 'scrypt$16384$8$16'],
  ])(
    'refuses a stored hash that asks for more or less work than allowed: %s',
    async (_name, head) => {
      const key = '00'.repeat(32);
      const started = performance.now();
      expect(
        await verifyPassword({ hash: `${head}$${'00'.repeat(16)}$${key}`, password: 'a' }),
      ).toBe(false);
      // Refused before any work, so it is quick whatever cost it asked for.
      expect(performance.now() - started).toBeLessThan(500);
    },
  );

  it('has dummy hashes in both formats that match nothing', async () => {
    const dummy = await dummyHashes();
    expect(needsRehash(dummy.current)).toBe(false);
    expect(needsRehash(dummy.legacy)).toBe(true);
    expect(await verifyPassword({ hash: dummy.current, password: 'anything' })).toBe(false);
    expect(await verifyPassword({ hash: dummy.legacy, password: 'anything' })).toBe(false);
    expect(await dummyHashes()).toBe(dummy);
  });
});

describe('checkCredential', () => {
  it(
    'accepts the right password in either format, and refuses a wrong one',
    async () => {
      const current = await hashPassword('right');
      const legacy = await betterAuthHash('right');
      for (const stored of [current, legacy]) {
        expect(await checkCredential({ stored, password: 'right', skip: false })).toBe(true);
        expect(await checkCredential({ stored, password: 'wrong', skip: false })).toBe(false);
      }
    },
    FULL_COST_TEST_TIMEOUT_MS,
  );

  it('refuses a missing account, and does nothing at all for a skipped attempt', async () => {
    expect(await checkCredential({ stored: null, password: 'right', skip: false })).toBe(false);
    const current = await hashPassword('right');
    // A skipped attempt is refused even with the right password, and costs no hashing.
    const started = performance.now();
    expect(await checkCredential({ stored: current, password: 'right', skip: true })).toBe(false);
    expect(performance.now() - started).toBeLessThan(50);
  });
});

describe('the checks every path does', () => {
  afterEach(() => {
    observeHashChecks(null);
  });

  /** How many checks at each cost one sign-in check does. */
  async function costsOf(stored: string | null, skip = false): Promise<Record<number, number>> {
    const counts: Record<number, number> = {};
    observeHashChecks((cost) => {
      counts[cost] = (counts[cost] ?? 0) + 1;
    });
    await checkCredential({ stored, password: 'a-wrong-password', skip });
    observeHashChecks(null);
    return counts;
  }

  it('does exactly one check at the current cost and one at the old cost, whatever the account', async () => {
    const current = await hashPassword('the right one');
    const legacy = await betterAuthHash('the right one');
    await dummyHashes();
    const expected = { [SCRYPT_COST.N]: 1, 16384: 1 };
    expect(await costsOf(null)).toEqual(expected);
    expect(await costsOf(current)).toEqual(expected);
    expect(await costsOf(legacy)).toEqual(expected);
  });

  it('does none at all for an attempt the throttle has refused', async () => {
    expect(await costsOf(null, true)).toEqual({});
  });
});

describe('the bounded password-check pool', () => {
  afterEach(() => {
    configureHashPool(2, 64);
  });

  it('runs a few checks at once, queues some, and refuses the rest at once', async () => {
    configureHashPool(1, 1);
    const results = await Promise.allSettled([
      hashPassword('a', small),
      hashPassword('b', small),
      hashPassword('c', small),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    const refused = results[2];
    expect(refused?.status === 'rejected' && refused.reason).toBeInstanceOf(HashPoolBusyError);
    // The pool is free again afterwards.
    await expect(hashPassword('d', small)).resolves.toMatch(/^scrypt\$/);
  });
});
