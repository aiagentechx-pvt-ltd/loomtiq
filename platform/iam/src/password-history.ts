import { and, desc, eq, inArray } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { verifyPassword } from './password-hash.js';
import { passwordHistory } from './schema.js';

/** A database or a transaction on it. */
type Executor = Pick<IamDatabase, 'select' | 'insert' | 'delete'>;

/**
 * True when `password` is one of the person's last `count` earlier passwords. The current
 * password is not in the history: callers compare with it separately. Each earlier hash is a full
 * scrypt check, so a large count costs time on a change, never on a sign-in.
 */
export async function inPasswordHistory(
  db: Executor,
  input: { userId: string; organizationId: string; password: string; count: number },
): Promise<boolean> {
  if (input.count <= 0) {
    return false;
  }
  const rows = await db
    .select({ hash: passwordHistory.hash })
    .from(passwordHistory)
    .where(
      and(
        eq(passwordHistory.userId, input.userId),
        eq(passwordHistory.organizationId, input.organizationId),
      ),
    )
    .orderBy(desc(passwordHistory.createdAt))
    .limit(input.count);
  for (const row of rows) {
    // One at a time: each check holds 128 MiB while it runs.
    if (await verifyPassword({ hash: row.hash, password: input.password })) {
      return true;
    }
  }
  return false;
}

/**
 * When the person last changed their password: the time of the newest entry in their history, or
 * null when it is empty (never changed, or a history count of 0 keeps nothing). Another
 * organisation's user is never matched.
 */
export async function passwordChangedAt(
  db: Pick<IamDatabase, 'select'>,
  input: { userId: string; organizationId: string },
): Promise<Date | null> {
  const [newest] = await db
    .select({ at: passwordHistory.createdAt })
    .from(passwordHistory)
    .where(
      and(
        eq(passwordHistory.userId, input.userId),
        eq(passwordHistory.organizationId, input.organizationId),
      ),
    )
    .orderBy(desc(passwordHistory.createdAt))
    .limit(1);
  return newest?.at ?? null;
}

/**
 * Keeps the hash a person is leaving, and forgets the oldest ones beyond `count`. With a count of
 * 0 nothing is kept, and anything kept before is removed. Hashes only, never a password.
 */
export async function rememberPassword(
  db: Executor,
  input: {
    userId: string;
    organizationId: string;
    /** The hash being replaced. Null when there is none to keep. */
    hash: string | null;
    count: number;
    at: Date;
  },
): Promise<void> {
  const mine = and(
    eq(passwordHistory.userId, input.userId),
    eq(passwordHistory.organizationId, input.organizationId),
  );
  if (input.hash !== null && input.count > 0) {
    await db.insert(passwordHistory).values({
      userId: input.userId,
      organizationId: input.organizationId,
      hash: input.hash,
      createdAt: input.at,
    });
  }
  const kept = await db
    .select({ id: passwordHistory.id })
    .from(passwordHistory)
    .where(mine)
    .orderBy(desc(passwordHistory.createdAt))
    .limit(Math.max(input.count, 0));
  const stale = await db.select({ id: passwordHistory.id }).from(passwordHistory).where(mine);
  const keep = new Set(kept.map((row) => row.id));
  const drop = stale.map((row) => row.id).filter((id) => !keep.has(id));
  if (drop.length > 0) {
    await db.delete(passwordHistory).where(and(mine, inArray(passwordHistory.id, drop)));
  }
}
