import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import {
  hashPassword as hashLegacyPassword,
  verifyPassword as verifyLegacyPassword,
} from 'better-auth/crypto';

/**
 * Salted scrypt at the cost OWASP's Password Storage Cheat Sheet lists first: N=2^17 (128 MiB),
 * r=8, p=1. A stored hash names its own cost, so the cost can rise again without breaking a login.
 */
export const SCRYPT_COST = { N: 131072, r: 8, p: 1, keyLength: 64 } as const;

export interface ScryptCost {
  readonly N: number;
  readonly r: number;
  readonly p: number;
  readonly keyLength: number;
}

const PREFIX = 'scrypt';

/**
 * A stored hash names its own cost, and a stored hash is data: it may not ask for more work than
 * this. N is a power of two from 2^14 (the old Better Auth cost) to 2^20, r up to 32, p up to 4.
 */
const MIN_N = 2 ** 14;
const MAX_N = 2 ** 20;
const MAX_R = 32;
/** Better Auth's old cost, for the observer. */
const LEGACY_N = 16384;
const MAX_P = 4;

/** Raised when too many password checks are running or waiting. The caller answers 503. */
export class HashPoolBusyError extends Error {
  constructor() {
    super('Too many password checks are in progress.');
    this.name = 'HashPoolBusyError';
  }
}

/**
 * At most `concurrency` scrypt runs at a time (each holds up to 128 MiB) and at most `queue` wait.
 * A request past that is refused at once, so a burst of sign-ins cannot exhaust memory or the
 * thread pool.
 */
class BoundedPool {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private concurrency: number,
    private queue: number,
  ) {}

  configure(concurrency: number, queue: number): void {
    this.concurrency = concurrency;
    this.queue = queue;
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.concurrency) {
      if (this.waiting.length >= this.queue) {
        throw new HashPoolBusyError();
      }
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.running += 1;
    }
    try {
      return await work();
    } finally {
      const next = this.waiting.shift();
      if (next) {
        // The slot passes to the next waiter without being released.
        next();
      } else {
        this.running -= 1;
      }
    }
  }
}

/**
 * Two at a time, not four: libuv's thread pool has four threads and also serves DNS and file work, so
 * two scrypt runs leave half of it free under load. Each run holds up to 128 MiB, so this also caps memory.
 */
const pool = new BoundedPool(2, 64);

let observer: ((cost: number) => void) | null = null;

/** For tests: told the N of every scrypt check this module starts (2^14 for the old format). */
export function observeHashChecks(next: ((cost: number) => void) | null): void {
  observer = next;
}

/** For tests and deployment: how many checks run at once, and how many may wait. */
export function configureHashPool(concurrency: number, queue: number): void {
  pool.configure(concurrency, queue);
}

/** Node refuses a scrypt that needs more than `maxmem`. 128 * N * r * p is the working set; double it for slack. */
function maxMemory(cost: ScryptCost): number {
  return 256 * cost.N * cost.r * cost.p;
}

function derive(password: string, salt: Buffer, cost: ScryptCost): Promise<Buffer> {
  observer?.(cost.N);
  return pool.run(
    () =>
      new Promise<Buffer>((resolve, reject) => {
        scrypt(
          password.normalize('NFKC'),
          salt,
          cost.keyLength,
          { N: cost.N, r: cost.r, p: cost.p, maxmem: maxMemory(cost) },
          (error, key) => (error ? reject(error) : resolve(key)),
        );
      }),
  );
}

/** `scrypt$N$r$p$salt$key`, salt and key in hex. */
export async function hashPassword(
  password: string,
  cost: ScryptCost = SCRYPT_COST,
): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, cost);
  return [PREFIX, cost.N, cost.r, cost.p, salt.toString('hex'), key.toString('hex')].join('$');
}

function parse(hash: string): { cost: ScryptCost; salt: Buffer; key: Buffer } | null {
  const [prefix, n, r, p, salt, key, ...rest] = hash.split('$');
  if (prefix !== PREFIX || rest.length > 0 || !salt || !key) {
    return null;
  }
  const cost = { N: Number(n), r: Number(r), p: Number(p), keyLength: key.length / 2 };
  const integers = [cost.N, cost.r, cost.p, cost.keyLength].every(
    (value) => Number.isInteger(value) && value > 0,
  );
  const powerOfTwo = (cost.N & (cost.N - 1)) === 0;
  const bounded =
    cost.N >= MIN_N &&
    cost.N <= MAX_N &&
    powerOfTwo &&
    cost.r <= MAX_R &&
    cost.p <= MAX_P &&
    cost.keyLength <= 128;
  return integers && bounded
    ? { cost, salt: Buffer.from(salt, 'hex'), key: Buffer.from(key, 'hex') }
    : null;
}

/** True for a hash in the format this module writes. A malformed or out-of-bounds one is not. */
function isCurrentFormat(hash: string): boolean {
  return hash.startsWith(`${PREFIX}$`);
}

/**
 * Checks a password against a stored hash. A hash without the `scrypt$` prefix was made by Better
 * Auth's own hasher (N=16384, r=16, p=1, `salt:key`) before this one existed, and is checked by it.
 * A `scrypt$` hash whose cost is outside the bounds is refused without running.
 */
export async function verifyPassword(input: { hash: string; password: string }): Promise<boolean> {
  const parsed = parse(input.hash);
  if (!parsed) {
    if (isCurrentFormat(input.hash)) {
      return false;
    }
    // A stored value that is neither format cannot match.
    observer?.(LEGACY_N);
    return pool
      .run(() => verifyLegacyPassword(input))
      .catch((error: unknown) => {
        if (error instanceof HashPoolBusyError) {
          throw error;
        }
        return false;
      });
  }
  const key = await derive(input.password, parsed.salt, parsed.cost);
  return key.length === parsed.key.length && timingSafeEqual(key, parsed.key);
}

/** True for a hash made at another cost than the current one, including every hash from Better Auth's hasher. */
export function needsRehash(hash: string, cost: ScryptCost = SCRYPT_COST): boolean {
  const parsed = parse(hash);
  return (
    !parsed ||
    parsed.cost.N !== cost.N ||
    parsed.cost.r !== cost.r ||
    parsed.cost.p !== cost.p ||
    parsed.cost.keyLength !== cost.keyLength
  );
}

interface DummyHashes {
  current: string;
  legacy: string;
}

let dummies: Promise<DummyHashes> | null = null;

/**
 * One hash at the current cost and one in Better Auth's old format, neither matching any password.
 * Made once per process, and started when sign-in is set up, so the first request does not pay.
 */
export function dummyHashes(): Promise<DummyHashes> {
  dummies ??= (async () => {
    const secret = randomBytes(24).toString('hex');
    return { current: await hashPassword(secret), legacy: await hashLegacyPassword(secret) };
  })();
  return dummies;
}

/**
 * The one way a sign-in checks a password. Every path does one check at the current cost and one at
 * the old cost, so the time says nothing about whether the code exists or which format its hash is in:
 *
 * - a hash in the current format: the real check at the current cost, then a dummy at the old cost;
 * - a hash in the old format: the real check at the old cost, then a dummy at the current cost;
 * - no such account: a dummy at each cost.
 *
 * `skip` is for an attempt the throttle has already refused: nothing is checked, which costs the
 * server nothing and tells the caller nothing, because an unknown code is throttled the same way.
 * Once no old-format hash is left, the old-cost dummy is the one thing to remove here.
 */
export async function checkCredential(input: {
  stored: string | null;
  password: string;
  skip: boolean;
}): Promise<boolean> {
  if (input.skip) {
    return false;
  }
  const dummy = await dummyHashes();
  const stored = input.stored;
  if (stored !== null && !isCurrentFormat(stored)) {
    const matched = await verifyPassword({ hash: stored, password: input.password });
    await verifyPassword({ hash: dummy.current, password: input.password });
    return matched;
  }
  const matched =
    stored === null ? false : await verifyPassword({ hash: stored, password: input.password });
  if (stored === null) {
    await verifyPassword({ hash: dummy.current, password: input.password });
  }
  await verifyPassword({ hash: dummy.legacy, password: input.password });
  return matched;
}
