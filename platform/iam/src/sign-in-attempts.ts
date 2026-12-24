import { createHmac } from 'node:crypto';
import { and, count, eq, gt, inArray, isNotNull, isNull, lt, lte, max, ne, or } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { signInAttempt } from './schema.js';

export type AttemptOutcome = 'success' | 'failure' | 'throttled';

/** Why an attempt failed, kept for the security audit log. The person at the sign-in page is told none of it. */
export type FailureCategory =
  | 'unknown-code'
  | 'unknown-badge'
  | 'unknown-device'
  | 'wrong-pin'
  | 'code-pin-not-allowed'
  | 'recent-not-allowed'
  | 'wrong-password'
  | 'wrong-current-password'
  | 'wrong-unlock-password'
  | 'throttled'
  | 'access-not-active'
  | 'temporary-expired'
  | 'same-as-temporary-pin';

/** Who is attempting and from where. `accountKey` is `attemptKey` of the code as typed. */
export interface AttemptSource {
  organizationId: string | null;
  accountKey: string;
  ip: string;
  userAgent: string | null;
  /**
   * The floor device the attempt came from. The failures of an enrolled one are counted for it and
   * not for the address, which all devices of a site can share (#1226). A revoked one is only noted
   * for the audit log and is counted for its address.
   */
  device?: { id: string; isRevoked: boolean };
  /** The browser holds a live known-device entry for this account: the per-account counter does not delay it. */
  knownDevice?: boolean;
}

export interface ThrottleLimits {
  attempts: number;
  windowMinutes: number;
}

/** The first wait, which then doubles for each failure past the limit. */
const BASE_DELAY_MS = 10_000;
/** A sender (an enrolled floor device, or else a client address) may fail this many times more than one account, within one customer, before it is slowed. */
const SENDER_FACTOR = 4;
/** When this many failures are seen across a customer, senders that have already failed are slowed. */
const CUSTOMER_FACTOR = 50;
/** One throttled row is kept per customer and device, or address, in this time, so refused attempts cannot flood the audit log. */
const THROTTLED_ROW_INTERVAL_MS = 60_000;
/** Delivered attempts, old counters and attempts that never finished are kept this long, then removed. Throttling never looks back further than a day. */
const RETENTION_MS = 2 * 24 * 60 * 60 * 1000;
/** An event the product has not taken is kept this long before it is dropped. */
const UNDELIVERED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** A claimed event is not offered to another reader for this long. */
const LEASE_MS = 60_000;
/** After this many deliveries that did not finish, an event is left alone (dead). */
export const MAX_DELIVERY_ATTEMPTS = 10;
const MAX_LOGIN_KEY = 200;

/**
 * A keyed digest of the typed code, scoped to the customer, so the stored value cannot be guessed
 * back to a code without the server's secret. Known and unknown codes are keyed the same way, and a
 * password typed into the code field is never stored.
 */
export function attemptKey(
  secret: string,
  organizationId: string | null,
  loginKey: string,
): string {
  return createHmac('sha256', secret)
    .update(`iam.sign-in-attempt\n${organizationId ?? ''}\n${loginKey.slice(0, MAX_LOGIN_KEY)}`)
    .digest('hex');
}

/** The wait after the failure that is `excess` past a limit: doubling, and never longer than the window. */
export function backoffMs(excess: number, windowMinutes: number): number {
  const exponent = Math.min(Math.max(excess, 0), 30);
  return Math.min(windowMinutes * 60_000, BASE_DELAY_MS * 2 ** exponent);
}

function overLimit(
  failures: { n: number; last: Date | null } | undefined,
  limit: number,
  windowMinutes: number,
  now: Date,
): boolean {
  if (!failures?.last || failures.n < limit) {
    return false;
  }
  return now.getTime() < failures.last.getTime() + backoffMs(failures.n - limit, windowMinutes);
}

function customerIs(organizationId: string | null) {
  return organizationId === null
    ? isNull(signInAttempt.organizationId)
    : eq(signInAttempt.organizationId, organizationId);
}

/**
 * The attempts of the same sender: its enrolled device, or else its client address. The rows of
 * enrolled devices are left out for an address: mistyped PINs at the handhelds of a site must not
 * slow the password sign-ins behind the same address. A row does not say whether its device was
 * enrolled, but a failure of a revoked one always settles as `unknown-device`. Until then its row is counted for
 * no address, which gives no guess away: no PIN is checked for a revoked device.
 */
function senderIs({ device, ip }: AttemptSource) {
  if (device && !device.isRevoked) {
    return eq(signInAttempt.deviceId, device.id);
  }
  return and(
    eq(signInAttempt.ip, ip),
    or(isNull(signInAttempt.deviceId), eq(signInAttempt.category, 'unknown-device')),
  );
}

/** The throttled attempts that say the same in the audit log: one device, or one address with no device. */
function throttledAlike({ device, ip }: AttemptSource) {
  return device
    ? eq(signInAttempt.deviceId, device.id)
    : and(eq(signInAttempt.ip, ip), isNull(signInAttempt.deviceId));
}

/**
 * Whether the attempt `own` must wait. The attempt is already in the table as a failure, so
 * parallel attempts all see each other: the counts leave `own` out, and any one that sees the limit
 * reached by the others is refused. At most `limits.attempts` attempts per account are ever checked.
 */
async function throttledBy(
  db: IamDatabase,
  own: string,
  source: AttemptSource,
  limits: ThrottleLimits,
  now: Date,
): Promise<boolean> {
  const since = new Date(now.getTime() - limits.windowMinutes * 60_000);
  const others = ne(signInAttempt.id, own);
  const account = and(
    customerIs(source.organizationId),
    eq(signInAttempt.accountKey, source.accountKey),
  );
  const [lastGood] = await db
    .select({ at: max(signInAttempt.occurredAt) })
    .from(signInAttempt)
    .where(and(account, eq(signInAttempt.outcome, 'success')));
  const accountSince = lastGood?.at && lastGood.at > since ? lastGood.at : since;
  const [accountFailures] = await db
    .select({ n: count(), last: max(signInAttempt.occurredAt) })
    .from(signInAttempt)
    .where(
      and(
        account,
        others,
        eq(signInAttempt.outcome, 'failure'),
        gt(signInAttempt.occurredAt, accountSince),
      ),
    );
  const [senderFailures] = await db
    .select({ n: count(), last: max(signInAttempt.occurredAt) })
    .from(signInAttempt)
    .where(
      and(
        // Per customer: one customer's failures never slow another customer's people, even when a proxy gives them one address.
        customerIs(source.organizationId),
        senderIs(source),
        others,
        eq(signInAttempt.outcome, 'failure'),
        gt(signInAttempt.occurredAt, since),
      ),
    );
  const [customerFailures] = await db
    .select({ n: count(), last: max(signInAttempt.occurredAt) })
    .from(signInAttempt)
    .where(
      and(
        customerIs(source.organizationId),
        others,
        eq(signInAttempt.outcome, 'failure'),
        gt(signInAttempt.occurredAt, since),
      ),
    );
  return (
    (source.knownDevice !== true &&
      overLimit(accountFailures, limits.attempts, limits.windowMinutes, now)) ||
    overLimit(senderFailures, limits.attempts * SENDER_FACTOR, limits.windowMinutes, now) ||
    ((senderFailures?.n ?? 0) > 0 &&
      overLimit(customerFailures, limits.attempts * CUSTOMER_FACTOR, limits.windowMinutes, now))
  );
}

/**
 * Starts an attempt: records it as a failure now, before anything is checked, and says whether it
 * must wait. Finish it with `finishAttempt` (kept as what it turned out to be) or `discardAttempt`
 * (not a guess). An attempt that is never finished stays counted as a failure.
 */
export async function beginAttempt(
  db: IamDatabase,
  source: AttemptSource,
  limits: ThrottleLimits,
  now: Date = new Date(),
): Promise<{ id: string; throttled: boolean }> {
  const [row] = await db
    .insert(signInAttempt)
    .values({
      organizationId: source.organizationId,
      accountKey: source.accountKey,
      ip: source.ip,
      userAgent: source.userAgent?.slice(0, 400) ?? null,
      deviceId: source.device?.id ?? null,
      outcome: 'failure',
      occurredAt: now,
    })
    .returning({ id: signInAttempt.id });
  if (!row) {
    throw new Error('The sign-in attempt could not be recorded.');
  }
  return { id: row.id, throttled: await throttledBy(db, row.id, source, limits, now) };
}

/** Records a sign-in that needed no throttle check: the one that follows a ticket, whose password was checked earlier. */
export async function recordSuccess(
  db: IamDatabase,
  source: AttemptSource,
  userId: string,
  now: Date = new Date(),
): Promise<void> {
  await db.insert(signInAttempt).values({
    organizationId: source.organizationId,
    accountKey: source.accountKey,
    ip: source.ip,
    userAgent: source.userAgent?.slice(0, 400) ?? null,
    deviceId: source.device?.id ?? null,
    userId,
    outcome: 'success',
    occurredAt: now,
  });
}

/**
 * Settles an attempt as what it turned out to be. A throttled attempt is kept once per customer and
 * device, or address, a minute, and is not counted; the ones in between are removed.
 */
export async function finishAttempt(
  db: IamDatabase,
  id: string,
  source: AttemptSource,
  result: { outcome: AttemptOutcome; category?: FailureCategory; userId?: string | null },
  now: Date = new Date(),
): Promise<void> {
  if (result.outcome === 'throttled') {
    const recent = await db
      .select({ id: signInAttempt.id })
      .from(signInAttempt)
      .where(
        and(
          customerIs(source.organizationId),
          ne(signInAttempt.id, id),
          throttledAlike(source),
          eq(signInAttempt.outcome, 'throttled'),
          gt(signInAttempt.occurredAt, new Date(now.getTime() - THROTTLED_ROW_INTERVAL_MS)),
        ),
      )
      .limit(1);
    if (recent.length > 0) {
      await discardAttempt(db, id);
      return;
    }
  }
  await db
    .update(signInAttempt)
    .set({
      outcome: result.outcome,
      category: result.category ?? null,
      userId: result.userId ?? null,
      occurredAt: now,
    })
    .where(eq(signInAttempt.id, id));
}

/**
 * Settles an attempt as a right password at unlock. It counts as a success for the throttle, so the
 * account's earlier wrong guesses stop counting, but it is stored as already delivered: it is not a
 * sign-in, and the audit drain must not write it as a login.
 */
export async function settleUnlock(
  db: IamDatabase,
  id: string,
  userId: string,
  now: Date = new Date(),
): Promise<void> {
  await db
    .update(signInAttempt)
    .set({ outcome: 'success', category: null, userId, occurredAt: now, deliveredAt: now })
    .where(eq(signInAttempt.id, id));
}

/** Removes an attempt that was not a guess: the right password with another rule unmet, or a ticket issued. */
export async function discardAttempt(db: IamDatabase, id: string): Promise<void> {
  await db.delete(signInAttempt).where(eq(signInAttempt.id, id));
}

/** One attempt waiting to be written to the product's audit log. */
export interface PendingSignInEvent {
  id: string;
  organizationId: string;
  at: Date;
  outcome: AttemptOutcome;
  category: FailureCategory | null;
  /** The IAM user, which is also the product's user id. Null for an unknown code. */
  userId: string | null;
  ip: string;
  userAgent: string | null;
  /** The floor device the attempt came from, or null for a browser. */
  deviceId: string | null;
}

/**
 * Claims up to `limit` of the oldest finished events of these customers that nobody has delivered,
 * for a minute. Two readers never get the same event: the rows are locked and skipped
 * (`FOR UPDATE SKIP LOCKED`) while the claim is written. An event that is not acknowledged is
 * offered again when its claim ends, until it has been tried `MAX_DELIVERY_ATTEMPTS` times; after
 * that it is left alone, so one bad event cannot block the ones behind it.
 */
export async function takeSignInEvents(
  db: IamDatabase,
  input: { limit: number; organizationIds: readonly string[]; now?: Date },
): Promise<PendingSignInEvent[]> {
  if (input.organizationIds.length === 0 || input.limit <= 0) {
    return [];
  }
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(signInAttempt)
      .where(
        and(
          isNull(signInAttempt.deliveredAt),
          inArray(signInAttempt.organizationId, [...input.organizationIds]),
          lt(signInAttempt.deliveryAttempts, MAX_DELIVERY_ATTEMPTS),
          or(isNull(signInAttempt.claimedUntil), lte(signInAttempt.claimedUntil, now)),
          // Finished attempts only: a success, or a failure that has its category.
          or(eq(signInAttempt.outcome, 'success'), isNotNull(signInAttempt.category)),
        ),
      )
      .orderBy(signInAttempt.occurredAt)
      .limit(input.limit)
      .for('update', { skipLocked: true });
    if (rows.length === 0) {
      return [];
    }
    for (const row of rows) {
      await tx
        .update(signInAttempt)
        .set({
          claimedUntil: new Date(now.getTime() + LEASE_MS),
          deliveryAttempts: row.deliveryAttempts + 1,
        })
        .where(eq(signInAttempt.id, row.id));
    }
    return rows.flatMap((row) =>
      row.organizationId
        ? [
            {
              id: row.id,
              organizationId: row.organizationId,
              at: row.occurredAt,
              outcome: row.outcome as AttemptOutcome,
              category: row.category as FailureCategory | null,
              userId: row.userId,
              ip: row.ip,
              userAgent: row.userAgent,
              deviceId: row.deviceId,
            },
          ]
        : [],
    );
  });
}

/** Marks events delivered, and removes rows that nothing will read again. */
export async function acknowledgeSignInEvents(
  db: IamDatabase,
  ids: readonly string[],
  now: Date = new Date(),
): Promise<void> {
  if (ids.length > 0) {
    await db
      .update(signInAttempt)
      .set({ deliveredAt: now })
      .where(inArray(signInAttempt.id, [...ids]));
  }
  const cutoff = new Date(now.getTime() - RETENTION_MS);
  await db.delete(signInAttempt).where(
    or(
      and(lt(signInAttempt.occurredAt, cutoff), isNotNull(signInAttempt.deliveredAt)),
      // A counter for a request that matched no customer, or an attempt that never finished.
      and(lt(signInAttempt.occurredAt, cutoff), isNull(signInAttempt.organizationId)),
      and(
        lt(signInAttempt.occurredAt, cutoff),
        eq(signInAttempt.outcome, 'failure'),
        isNull(signInAttempt.category),
      ),
      lt(signInAttempt.occurredAt, new Date(now.getTime() - UNDELIVERED_RETENTION_MS)),
    ),
  );
}
