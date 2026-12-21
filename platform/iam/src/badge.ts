import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { resolvePolicy } from './policy.js';
import { badge, login } from './schema.js';

/** 128 bits is the least a guess-proof secret needs; 24 bytes is 192 bits. */
export const BADGE_TOKEN_BYTES = 24;

/** The QR text starts with this, so the app can reject any other QR code early. */
export const BADGE_PAYLOAD_PREFIX = 'lq1.';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export class BadgeError extends Error {
  constructor(
    readonly code: 'person-missing',
    message: string,
  ) {
    super(message);
    this.name = 'BadgeError';
  }
}

export interface IssueBadgeInput {
  organizationId: string;
  userId: string;
  /** Who issued it, for the row's own record. The product audits it separately. */
  issuedBy: string;
}

export interface IssuedBadge {
  badgeId: string;
  userId: string;
  issuedAt: Date;
  expiresAt: Date | null;
  /** The QR text. It is not stored and is never returned again. */
  qrPayload: string;
}

export interface LiveBadge {
  badgeId: string;
  issuedAt: Date;
  expiresAt: Date | null;
}

export interface RevokeBadgeInput {
  organizationId: string;
  badgeId: string;
  revokedBy: string;
}

/** The QR text of a new badge: the prefix and base64url text of random bytes. It holds nothing about the person. */
export function newBadgePayload(): string {
  return `${BADGE_PAYLOAD_PREFIX}${randomBytes(BADGE_TOKEN_BYTES).toString('base64url')}`;
}

/**
 * SHA-256 of the whole QR text, not a slow password hash: the token is a random secret of at least
 * 128 bits, so guessing it is out of reach whatever the hash speed, and the check runs on every scan.
 */
export function hashBadgePayload(payload: string): string {
  return createHash('sha256').update(payload).digest('hex');
}

/** A badge that is not revoked and has not run out at `now`. */
function liveBadge(now: Date) {
  return and(isNull(badge.revokedAt), or(isNull(badge.expiresAt), gt(badge.expiresAt, now)));
}

/**
 * Issues a badge and returns it with its QR text. The person's other badge, if any, is revoked in
 * the same transaction, so the old text stops working at once. The person's login row is locked first,
 * so two issues at once run one after the other and the later one wins; the partial unique index
 * still refuses a second active badge if anything else gets past that.
 */
export async function issueBadge(db: IamDatabase, input: IssueBadgeInput): Promise<IssuedBadge> {
  const { values } = await resolvePolicy(db, input.organizationId, 'mobile');
  const qrPayload = newBadgePayload();
  return db.transaction(async (tx) => {
    const [person] = await tx
      .select({ userId: login.userId })
      .from(login)
      .where(and(eq(login.organizationId, input.organizationId), eq(login.userId, input.userId)))
      .for('update');
    if (!person) {
      throw new BadgeError('person-missing', 'The person was not found.');
    }
    // Taken after the lock, so a replaced badge is never revoked before it was issued.
    const issuedAt = new Date();
    const expiresAt = new Date(
      issuedAt.getTime() + values.badge.lifetimeDays * MILLISECONDS_PER_DAY,
    );
    await tx
      .update(badge)
      .set({ revokedAt: issuedAt, revokedBy: input.issuedBy })
      .where(and(eq(badge.userId, input.userId), isNull(badge.revokedAt)));
    const [row] = await tx
      .insert(badge)
      .values({
        organizationId: input.organizationId,
        userId: input.userId,
        tokenHash: hashBadgePayload(qrPayload),
        issuedAt,
        issuedBy: input.issuedBy,
        expiresAt,
      })
      .returning();
    if (!row) {
      throw new Error('The badge was not saved.');
    }
    return { badgeId: row.id, userId: row.userId, issuedAt, expiresAt, qrPayload };
  });
}

/** The badge the person holds now, without its QR text, or null when they hold none. */
export async function readBadge(
  db: IamDatabase,
  input: { organizationId: string; userId: string },
): Promise<LiveBadge | null> {
  const [row] = await db
    .select()
    .from(badge)
    .where(
      and(
        eq(badge.organizationId, input.organizationId),
        eq(badge.userId, input.userId),
        liveBadge(new Date()),
      ),
    );
  return row ? { badgeId: row.id, issuedAt: row.issuedAt, expiresAt: row.expiresAt } : null;
}

/**
 * Revokes that badge only if it is still the person's live one, and says whether it did. A badge
 * that was revoked, has expired, was replaced or belongs to another organisation answers `not-live`
 * and nothing changes, so a repeat is safe. The check and the write are one statement.
 */
export async function revokeBadge(
  db: IamDatabase,
  input: RevokeBadgeInput,
): Promise<'revoked' | 'not-live'> {
  const now = new Date();
  const revoked = await db
    .update(badge)
    .set({ revokedAt: now, revokedBy: input.revokedBy })
    .where(
      and(
        eq(badge.organizationId, input.organizationId),
        eq(badge.id, input.badgeId),
        liveBadge(now),
      ),
    )
    .returning({ id: badge.id });
  return revoked.length > 0 ? 'revoked' : 'not-live';
}

/**
 * The person who holds the scanned QR text, or null for an unknown, revoked or expired badge, one of
 * another organisation, or one of a disabled login. Every miss does the same work: one hash and one
 * read by the unique hash.
 */
export async function findBadgeUser(
  db: IamDatabase,
  input: { organizationId: string; token: string },
): Promise<{ userId: string; badgeId: string } | null> {
  const [row] = await db
    .select({ userId: badge.userId, badgeId: badge.id })
    .from(badge)
    .innerJoin(login, eq(login.userId, badge.userId))
    .where(
      and(
        eq(badge.tokenHash, hashBadgePayload(input.token)),
        eq(badge.organizationId, input.organizationId),
        liveBadge(new Date()),
        isNull(login.disabledAt),
      ),
    );
  return row ?? null;
}
