import { createHash } from 'node:crypto';
import { and, eq, gt, inArray, isNull, like, ne, or } from 'drizzle-orm';
import {
  changeTicketIdentifierPrefix,
  floorPinTicketIdentifierPrefix,
  ticketValuePrefix,
} from './change-ticket.js';
import type { IamDatabase } from './db.js';
import { HashPoolBusyError, verifyPassword } from './password-hash.js';
import {
  account,
  login,
  oauthAccessToken,
  oauthRefreshToken,
  session,
  verification,
} from './schema.js';

/**
 * Ends the user's sessions and tokens, and any password-change or floor PIN change ticket still
 * waiting for them, in one transaction. `endSessions` locks the sessions first, so a token stored
 * meanwhile is deleted or refused.
 */
export async function revokeUser(iam: { db: IamDatabase }, userId: string): Promise<void> {
  await iam.db.transaction(async (tx) => {
    await lockLogin(tx, userId);
    const sessions = await tx
      .select({ id: session.id })
      .from(session)
      .where(eq(session.userId, userId));
    await endSessions(
      tx,
      sessions.map((row) => row.id),
    );
    // A sign-in that finished after the list above was read.
    await tx.delete(session).where(eq(session.userId, userId));
    // What is left has no session any more.
    await tx.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, userId));
    await tx.delete(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId));
    await deleteTickets(tx, userId, changeTicketIdentifierPrefix);
    await deleteTickets(tx, userId, floorPinTicketIdentifierPrefix);
  });
}

/**
 * Makes two revokes of one person run one after the other. Each deletes late sessions in no set
 * order, so side by side they could block each other. Floor sign-in locks the login first too.
 * Using up a temporary password takes this lock as well, so it waits for a reset still being stored.
 */
export async function lockLogin(executor: IamExecutor, userId: string): Promise<void> {
  await executor
    .select({ userId: login.userId })
    .from(login)
    .where(eq(login.userId, userId))
    .for('update');
}

async function deleteTickets(
  executor: IamExecutor,
  userId: string,
  identifierPrefix: string,
): Promise<void> {
  await executor
    .delete(verification)
    .where(
      and(
        like(verification.identifier, `${identifierPrefix}%`),
        like(verification.value, `${ticketValuePrefix(userId)}%`),
      ),
    );
}

/** How Better Auth stores a refresh token: the SHA-256 of the token, base64url without padding. */
export function storedRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

/**
 * Ends every session and token of the user except the one that holds `keepRefreshToken`: the
 * sign-in the person is using to change their password. Pending password-change tickets go too.
 * A token IAM does not recognise (an old rotation, or none) keeps nothing, which is the safe side.
 */
export async function revokeOtherSessions(
  iam: { db: IamDatabase },
  userId: string,
  keepRefreshToken: string | null,
): Promise<void> {
  const kept = await keptRefreshToken(iam.db, userId, keepRefreshToken);
  if (!kept) {
    await revokeUser(iam, userId);
    return;
  }
  const isOther = kept.sessionId
    ? and(eq(session.userId, userId), ne(session.id, kept.sessionId))
    : eq(session.userId, userId);
  await iam.db.transaction(async (tx) => {
    await lockLogin(tx, userId);
    const others = await tx.select({ id: session.id }).from(session).where(isOther);
    await endSessions(
      tx,
      others.map((row) => row.id),
    );
    // A sign-in that finished with the old password after the list above was read.
    await tx.delete(session).where(isOther);
    // What is left has no session any more, or shares the kept one.
    await tx
      .delete(oauthAccessToken)
      .where(
        and(
          eq(oauthAccessToken.userId, userId),
          or(isNull(oauthAccessToken.refreshId), ne(oauthAccessToken.refreshId, kept.id)),
        ),
      );
    await tx
      .delete(oauthRefreshToken)
      .where(and(eq(oauthRefreshToken.userId, userId), ne(oauthRefreshToken.id, kept.id)));
    await deleteTickets(tx, userId, changeTicketIdentifierPrefix);
  });
}

/** The live refresh token the caller keeps, or undefined: then nothing is kept. */
async function keptRefreshToken(
  db: IamDatabase,
  userId: string,
  keepRefreshToken: string | null,
): Promise<{ id: string; sessionId: string | null } | undefined> {
  if (!keepRefreshToken) {
    return undefined;
  }
  const [kept] = await db
    .select({ id: oauthRefreshToken.id, sessionId: oauthRefreshToken.sessionId })
    .from(oauthRefreshToken)
    .where(
      and(
        eq(oauthRefreshToken.userId, userId),
        eq(oauthRefreshToken.token, storedRefreshToken(keepRefreshToken)),
        isNull(oauthRefreshToken.revoked),
      ),
    )
    .limit(1);
  return kept;
}

export interface OtherSessionsInput {
  /** The organisation of the caller. A user of another organisation has nothing here. */
  organizationId: string;
  userId: string;
  /** As for `revokeOtherSessions`: the sign-in that stays. Null, or one IAM does not know, keeps none. */
  keepRefreshToken: string | null;
  /**
   * The refresh tokens the product's own browser sessions hold. The product counts those sessions
   * itself, so they are left out here and one sign-in is never counted twice. They still end.
   */
  browserRefreshTokens: readonly string[];
}

/**
 * The live refresh tokens (not revoked, not expired) that `endOtherSessions` would end and count:
 * every one of the user's except the kept one and those the product's browser sessions hold. The
 * count and the end both read this, so what the profile shows is what ending them reports.
 */
async function otherLiveRefreshTokens(
  db: IamDatabase,
  input: OtherSessionsInput,
  now: Date,
): Promise<string[]> {
  const kept = await keptRefreshToken(db, input.userId, input.keepRefreshToken);
  const held = new Set(input.browserRefreshTokens.map(storedRefreshToken));
  const live = await db
    .select({ id: oauthRefreshToken.id, token: oauthRefreshToken.token })
    .from(oauthRefreshToken)
    .where(
      and(
        eq(oauthRefreshToken.userId, input.userId),
        isNull(oauthRefreshToken.revoked),
        or(isNull(oauthRefreshToken.expiresAt), gt(oauthRefreshToken.expiresAt, now)),
      ),
    );
  return live
    .filter((row) => row.id !== kept?.id && !held.has(row.token))
    .map((row) => row.id)
    .sort();
}

async function isMember(
  db: IamDatabase,
  input: Pick<OtherSessionsInput, 'organizationId' | 'userId'>,
): Promise<boolean> {
  const [member] = await db
    .select({ userId: login.userId })
    .from(login)
    .where(and(eq(login.userId, input.userId), eq(login.organizationId, input.organizationId)))
    .limit(1);
  return member !== undefined;
}

/** How many sign-ins `endOtherSessions` would end now, outside the product's browser sessions. */
export async function countOtherSessions(
  iam: { db: IamDatabase },
  input: OtherSessionsInput,
): Promise<number> {
  if (!(await isMember(iam.db, input))) {
    return 0;
  }
  return (await otherLiveRefreshTokens(iam.db, input, new Date())).length;
}

/**
 * Ends every session and token of the user except the kept one (`revokeOtherSessions`), and
 * returns the ids of the live refresh tokens it ended that no browser session of the product held.
 * A user of another organisation is left alone.
 */
export async function endOtherSessions(
  iam: { db: IamDatabase },
  input: OtherSessionsInput,
): Promise<{ endedRefreshTokenIds: string[] }> {
  if (!(await isMember(iam.db, input))) {
    return { endedRefreshTokenIds: [] };
  }
  const ended = await otherLiveRefreshTokens(iam.db, input, new Date());
  await revokeOtherSessions(iam, input.userId, input.keepRefreshToken);
  return { endedRefreshTokenIds: ended };
}

/** What a query needs to run on the database or inside one of its transactions. */
export type IamExecutor = Pick<IamDatabase, 'select' | 'delete' | 'transaction'>;

/** Deletes refresh tokens and the access tokens issued from them. The access tokens go first. */
async function deleteRefreshTokens(
  executor: IamExecutor,
  refreshIds: readonly string[],
): Promise<void> {
  if (refreshIds.length === 0) {
    return;
  }
  await executor
    .delete(oauthAccessToken)
    .where(inArray(oauthAccessToken.refreshId, [...refreshIds]));
  await executor.delete(oauthRefreshToken).where(inArray(oauthRefreshToken.id, [...refreshIds]));
}

/**
 * Ends the sessions with the tokens issued from them, and returns how many it ended. Storing a token
 * takes a key-share lock on its session row, which waits for the lock taken here; once the session is
 * gone, the foreign key refuses the token. Keep the lock order, the sessions by id and then their
 * tokens: two calls that meet in another order would block each other.
 */
export async function endSessions(
  executor: IamExecutor,
  sessionIds: readonly string[],
): Promise<number> {
  if (sessionIds.length === 0) {
    return 0;
  }
  return executor.transaction(async (tx) => {
    const locked = await tx
      .select({ id: session.id })
      .from(session)
      .where(inArray(session.id, [...sessionIds]))
      .orderBy(session.id)
      .for('update');
    const lockedIds = locked.map((row) => row.id);
    if (lockedIds.length === 0) {
      return 0;
    }
    // Read only after the lock: a token stored while this waited for it is found here.
    const refreshTokens = await tx
      .select({ id: oauthRefreshToken.id })
      .from(oauthRefreshToken)
      .where(inArray(oauthRefreshToken.sessionId, lockedIds));
    await deleteRefreshTokens(
      tx,
      refreshTokens.map((row) => row.id),
    );
    await tx.delete(oauthAccessToken).where(inArray(oauthAccessToken.sessionId, lockedIds));
    // The tokens go first: deleting a session only clears the link from its tokens.
    await tx.delete(session).where(inArray(session.id, lockedIds));
    return lockedIds.length;
  });
}

/**
 * Whether a refresh token of the session has not expired. A revoked one counts: a refresh revokes
 * the old token before it stores the new one.
 */
export async function hasUnexpiredRefreshToken(
  db: IamDatabase,
  sessionId: string,
  now: Date,
): Promise<boolean> {
  const [unexpired] = await db
    .select({ id: oauthRefreshToken.id })
    .from(oauthRefreshToken)
    .where(
      and(
        eq(oauthRefreshToken.sessionId, sessionId),
        or(isNull(oauthRefreshToken.expiresAt), gt(oauthRefreshToken.expiresAt, now)),
      ),
    )
    .limit(1);
  return unexpired !== undefined;
}

/** Why a sign-in may not go on. `busy`: too many password checks are running to tell. */
export type StaleSignIn = 'disabled' | 'password-changed' | 'busy';

/** The password a sign-in was let in with, and the stored hash it matched. */
export interface AcceptedPassword {
  password: string;
  hash: string;
}

/**
 * For a sign-in that has just stored its session: ends it and says why when, after the sign-in read
 * the login, the login was disabled or removed or its password was changed. Null when nothing changed.
 *
 * A change that comes after this read finds the session itself, because `disableLogin`,
 * `issueTemporaryPassword` and `changePassword` end the sessions only once their change is committed.
 * That holds only while the session is committed before this read, so never run a sign-in in a transaction.
 */
export async function endStaleSession(
  db: IamDatabase,
  signedIn: { id: string; userId: string },
  accepted: AcceptedPassword,
): Promise<StaleSignIn | null> {
  const staleReason = await findStaleReason(db, signedIn.userId, accepted);
  if (staleReason) {
    await endSessions(db, [signedIn.id]);
  }
  return staleReason;
}

async function findStaleReason(
  db: IamDatabase,
  userId: string,
  accepted: AcceptedPassword,
): Promise<StaleSignIn | null> {
  const [active] = await db
    .select({ hash: account.password })
    .from(login)
    .leftJoin(account, and(eq(account.userId, login.userId), eq(account.providerId, 'credential')))
    .where(and(eq(login.userId, userId), isNull(login.disabledAt)));
  if (!active) {
    return 'disabled';
  }
  if (active.hash === accepted.hash) {
    return null;
  }
  if (active.hash === null) {
    return 'password-changed';
  }
  try {
    // Another sign-in may have stored the same password at the current cost: that is no change.
    const isSamePassword = await verifyPassword({
      hash: active.hash,
      password: accepted.password,
    });
    return isSamePassword ? null : 'password-changed';
  } catch (error) {
    if (error instanceof HashPoolBusyError) {
      return 'busy';
    }
    throw error;
  }
}

export interface EndSignInsInput {
  /** The organisation of the caller. A user of another organisation has nothing here. */
  organizationId: string;
  userId: string;
  /** The refresh tokens as the browser holds them. Sessions are left alone. */
  refreshTokens: readonly string[];
}

/**
 * Ends the sign-ins that the named refresh tokens of the user belong to: every refresh token of the
 * same authorization code, and the access tokens issued from them. So a token that IAM rotated and
 * whose answer never arrived ends too, though the caller cannot name it. IAM sessions stay: a browser
 * may share one with its newer sign-in. A user of another organisation is left alone.
 */
export async function endSignIns(iam: { db: IamDatabase }, input: EndSignInsInput): Promise<void> {
  if (input.refreshTokens.length === 0 || !(await isMember(iam.db, input))) {
    return;
  }
  const stored = input.refreshTokens.map(storedRefreshToken);
  await iam.db.transaction(async (tx) => {
    const isNamed = and(
      eq(oauthRefreshToken.userId, input.userId),
      inArray(oauthRefreshToken.token, stored),
    );
    const namedCodes = tx
      .select({ id: oauthRefreshToken.authorizationCodeId })
      .from(oauthRefreshToken)
      .where(isNamed);
    // A token without a code matches by its name alone.
    const isOfNamedSignIn = and(
      eq(oauthRefreshToken.userId, input.userId),
      inArray(oauthRefreshToken.authorizationCodeId, namedCodes),
    );
    const ended = await tx
      .select({ id: oauthRefreshToken.id })
      .from(oauthRefreshToken)
      .where(or(isNamed, isOfNamedSignIn));
    await deleteRefreshTokens(
      tx,
      ended.map((row) => row.id),
    );
  });
}
