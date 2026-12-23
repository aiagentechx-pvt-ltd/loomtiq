import { randomBytes } from 'node:crypto';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { and, eq, gt, isNull } from 'drizzle-orm';
import * as z from 'zod';
import { parseTicketValue, ticketIdentifier, ticketValue } from './change-ticket.js';
import type { IamDatabase } from './db.js';
import { findOrganizationIdByHost } from './host.js';
import { clientAddress, PEER_HEADER } from './client-address.js';
import {
  checkCredential,
  dummyHashes,
  hashPassword,
  HashPoolBusyError,
  needsRehash,
  verifyPassword,
} from './password-hash.js';
import {
  isKnownDevice,
  KNOWN_DEVICE_COOKIE,
  knownDeviceCookieAttributes,
  withKnownDevice,
} from './known-device.js';
import { inPasswordHistory } from './password-history.js';
import {
  checkNewPassword,
  PASSWORD_POLICY,
  passwordIssueMessage,
  type PasswordIssue,
} from './password-policy.js';
import { resolvePolicy } from './policy.js';
import {
  encodeRemembered,
  REMEMBERED_COOKIE,
  readCookieValue,
  REMEMBERED_MAX_AGE_SECONDS,
  rememberedCookieAttributes,
  rememberedFrom,
} from './remembered-employee.js';
import { endStaleSession, lockLogin } from './revoke-user.js';
import {
  attemptKey,
  beginAttempt,
  discardAttempt,
  finishAttempt,
  recordSuccess,
  type AttemptSource,
  type FailureCategory,
} from './sign-in-attempts.js';
import { account, login, user, verification } from './schema.js';

/** One message for every failure before the password is verified, an unknown host or code included. */
const INVALID_LOGIN = {
  code: 'INVALID_LOGIN',
  message: 'The employee code or password is not valid.',
} as const;

/** Said only after the password is verified, so it does not tell a stranger the code exists. The sign-in page maps 403 to "Your access is not active". */
const ACCESS_NOT_ACTIVE = {
  code: 'ACCESS_NOT_ACTIVE',
  message: 'This access is not active.',
} as const;

/** The temporary password is used up at the sign-in that issues the ticket, so only the desk can issue another. */
const CHANGE_EXPIRED = {
  code: 'CHANGE_EXPIRED',
  message: 'The temporary password has been used. Contact the support desk for a new one.',
} as const;

/** The code the sign-in page has always received for the first rule not met. The message lists them all. */
const passwordIssueCodes: Record<PasswordIssue, string> = {
  'too-short': 'PASSWORD_TOO_SHORT',
  'too-long': 'PASSWORD_TOO_LONG',
  'no-upper': 'PASSWORD_RULES_NOT_MET',
  'no-lower': 'PASSWORD_RULES_NOT_MET',
  'no-digit': 'PASSWORD_RULES_NOT_MET',
  'no-special': 'PASSWORD_RULES_NOT_MET',
  'same-as-temporary': 'PASSWORD_REUSED',
  'same-as-current': 'PASSWORD_REUSED',
  'recently-used': 'PASSWORD_REUSED',
};

/** Matches no organisation. An unknown host runs the same queries as a known one. */
const NO_ORGANISATION = '00000000-0000-0000-0000-000000000000';

/** Raised inside the change transaction to roll it back when the ticket no longer applies. */
class ChangeRefused extends Error {}

/** The login, its user and its credential hash in one round trip. */
function loginQuery(db: IamDatabase) {
  return db
    .select({ login, user, password: account.password })
    .from(login)
    .innerJoin(user, eq(user.id, login.userId))
    .leftJoin(account, and(eq(account.userId, login.userId), eq(account.providerId, 'credential')))
    .limit(1);
}

/**
 * Uses up the temporary password that was checked, and returns false when it cannot be used: it was
 * used, has expired, or was replaced by a new one since `hash` was read. The hash is read in its own
 * statement after the lock: a reset's update of the login holds the same lock, and one statement would still see the old hash.
 */
async function consumeTemporaryPassword(
  db: IamDatabase,
  { userId, hash, now }: { userId: string; hash: string; now: Date },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockLogin(tx, userId);
    const [stored] = await tx
      .select({ hash: account.password })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')));
    if (stored?.hash !== hash) {
      return false;
    }
    const consumed = await tx
      .update(login)
      .set({ temporaryConsumedAt: now, updatedAt: now })
      .where(
        and(
          eq(login.userId, userId),
          eq(login.mustChange, true),
          isNull(login.temporaryConsumedAt),
          gt(login.temporaryExpiresAt, now),
        ),
      )
      .returning({ userId: login.userId });
    return consumed.length > 0;
  });
}

function hostOf(ctx: {
  request?: Request | undefined;
  headers?: Headers | undefined;
}): string | null | undefined {
  return ctx.request?.headers.get('host') ?? ctx.headers?.get('host');
}

/** What the request tells about its client: an address (see `clientAddress`) and a browser. */
function clientOf(
  ctx: { request?: Request | undefined; headers?: Headers | undefined },
  hops: number,
  organizationId: string | null,
): { ip: string; userAgent: string | null } {
  const headers = ctx.request?.headers ?? ctx.headers;
  const address = clientAddress({
    forwardedFor: headers?.get('x-forwarded-for'),
    peer: headers?.get(PEER_HEADER),
    hops,
  });
  return {
    // With no address to tell, the customer shares one bucket: never one that spans customers.
    ip: address ?? `unknown:${organizationId ?? 'none'}`,
    userAgent: headers?.get('user-agent') ?? null,
  };
}

/** A request the server cannot take on now: too many password checks are running. */
const BUSY = {
  code: 'SERVER_BUSY',
  message: 'The service is busy. Try again in a moment.',
} as const;

/**
 * Sign-in by employee code, scoped to the customer that owns the request host.
 *
 * Better Auth's own `/sign-in/email` is disabled, so this is the only way to sign in.
 * The endpoints end in `setSessionCookie`, which is what the OAuth provider's hooks
 * watch for: they finish the authorization request the same way as for any sign-in.
 * A temporary password never reaches `setSessionCookie`. It yields a short-lived change
 * ticket, and the session starts only after the new password is set.
 */
export function employeeCodeLogin(
  db: IamDatabase,
  options: { trustedProxyHops: number; secureCookies?: boolean } = { trustedProxyHops: 0 },
): BetterAuthPlugin {
  /** Remembers the person on this browser, only when the customer's policy allows it. */
  const remember = (
    ctx: Parameters<typeof setSessionCookie>[0],
    allowed: boolean,
    code: string,
    name: string,
  ): void => {
    const person = allowed ? rememberedFrom(code, name) : null;
    if (person) {
      ctx.setCookie(REMEMBERED_COOKIE, encodeRemembered(person, ctx.context.secret), {
        ...rememberedCookieAttributes(options.secureCookies === true),
        maxAge: REMEMBERED_MAX_AGE_SECONDS,
      });
    } else {
      // A customer that stops allowing it also stops greeting by name on the next sign-in.
      ctx.setCookie(REMEMBERED_COOKIE, '', {
        ...rememberedCookieAttributes(options.secureCookies === true),
        maxAge: 0,
      });
    }
  };
  // Starts the two dummy hashes now, so the first sign-in does not pay for them.
  void dummyHashes().catch(() => undefined);
  return {
    id: 'employee-code-login',
    endpoints: {
      signInEmployeeCode: createAuthEndpoint(
        '/sign-in/employee-code',
        {
          method: 'POST',
          body: z.object({
            employeeCode: z.string().max(200),
            password: z.string().max(1024),
            /** "Keep me logged in", recorded on the session this sign-in creates. */
            keepSignedIn: z.boolean().optional(),
            oauth_query: z.string().optional(),
          }),
        },
        async (ctx) => {
          const { employeeCode, password } = ctx.body;
          ctx.setHeader('Cache-Control', 'no-store');
          // The same reads, writes and password work on every path, so a known code, an unknown
          // code and a throttled attempt cannot be told apart by their response or their work.
          const organizationId = await findOrganizationIdByHost(db, hostOf(ctx));
          const loginKey = employeeCode.trim().toLowerCase();
          const accountKey = attemptKey(ctx.context.secret, organizationId, loginKey);
          const deviceCookie = readCookieValue(
            (ctx.request?.headers ?? ctx.headers)?.get('cookie'),
            KNOWN_DEVICE_COOKIE,
          );
          const source: AttemptSource = {
            organizationId,
            accountKey,
            knownDevice: isKnownDevice({
              secret: ctx.context.secret,
              cookieValue: deviceCookie,
              accountKey,
            }),
            ...clientOf(ctx, options.trustedProxyHops, organizationId),
          };
          const { values } = await resolvePolicy(db, organizationId ?? NO_ORGANISATION, null);
          // The attempt is written as a failure before the password is checked, so parallel guesses count each other.
          const attempt = await beginAttempt(db, source, values.throttle);
          let settled = false;
          const finish = async (result: Parameters<typeof finishAttempt>[3]): Promise<void> => {
            settled = true;
            await finishAttempt(db, attempt.id, source, result);
          };
          const discard = async (): Promise<void> => {
            settled = true;
            await discardAttempt(db, attempt.id);
          };
          try {
            const rows = await loginQuery(db).where(
              and(
                eq(login.organizationId, organizationId ?? NO_ORGANISATION),
                eq(login.loginKey, loginKey),
              ),
            );
            const found = rows[0];
            const refuse = async (
              category: FailureCategory,
              userId: string | null,
              outcome: 'failure' | 'throttled' = 'failure',
            ): Promise<never> => {
              await finish({ outcome, category, userId });
              throw APIError.from('UNAUTHORIZED', INVALID_LOGIN);
            };
            const refuseInactive = async (userId: string): Promise<never> => {
              await finish({ outcome: 'failure', category: 'access-not-active', userId });
              throw APIError.from('FORBIDDEN', ACCESS_NOT_ACTIVE);
            };
            let verified: boolean;
            try {
              verified = await checkCredential({
                stored: found?.password ?? null,
                password,
                skip: attempt.throttled,
              });
            } catch (error) {
              if (error instanceof HashPoolBusyError) {
                await discard();
                throw APIError.from('SERVICE_UNAVAILABLE', BUSY);
              }
              throw error;
            }
            if (attempt.throttled) {
              return refuse('throttled', found?.login.userId ?? null, 'throttled');
            }
            if (!found?.password) {
              return refuse('unknown-code', null);
            }
            if (!verified) {
              return refuse('wrong-password', found.login.userId);
            }
            if (found.login.disabledAt !== null) {
              return refuseInactive(found.login.userId);
            }

            if (found.login.mustChange) {
              // The temporary password works for one sign-in and only until it expires.
              const now = new Date();
              const isConsumed = await consumeTemporaryPassword(db, {
                userId: found.login.userId,
                hash: found.password,
                now,
              });
              if (!isConsumed) {
                return refuse('temporary-expired', found.login.userId);
              }
              const ticket = randomBytes(32).toString('base64url');
              await ctx.context.internalAdapter.createVerificationValue({
                identifier: ticketIdentifier(ticket),
                value: ticketValue(found.login.userId, now),
                expiresAt: new Date(now.getTime() + PASSWORD_POLICY.changeTicketTtlMs),
              });
              // The password was right and this was not a guess; the sign-in is recorded when the new password is set.
              await discard();
              return ctx.json({ mustChangePassword: true, changeTicket: ticket });
            }

            // A session that cannot be made is not a guess: the attempt is dropped, not left as a failure.
            const session = await ctx.context.internalAdapter.createSession(
              found.user.id,
              false,
              { keepSignedIn: ctx.body.keepSignedIn === true && values.keepSignedInAllowed },
              // Without this the column's default is applied after the override and the tick is lost.
              true,
            );
            if (!session) {
              await discard();
              throw APIError.from('UNAUTHORIZED', INVALID_LOGIN);
            }
            const staleReason = await endStaleSession(db, session, {
              password,
              hash: found.password,
            });
            switch (staleReason) {
              case 'disabled':
                return refuseInactive(found.user.id);
              case 'password-changed':
                return refuse('wrong-password', found.user.id);
              case 'busy':
                await discard();
                throw APIError.from('SERVICE_UNAVAILABLE', BUSY);
              case null:
                break;
            }
            await finish({ outcome: 'success', userId: found.user.id });
            if (needsRehash(found.password)) {
              // The password is verified and in hand: store it at the current cost. If the password
              // checks are full, the old hash stays and the next sign-in tries again.
              try {
                await db
                  .update(account)
                  .set({ password: await hashPassword(password), updatedAt: new Date() })
                  .where(
                    and(
                      eq(account.userId, found.user.id),
                      eq(account.providerId, 'credential'),
                      eq(account.password, found.password),
                    ),
                  );
              } catch (error) {
                if (!(error instanceof HashPoolBusyError)) {
                  throw error;
                }
              }
            }
            await setSessionCookie(ctx, { session, user: found.user });
            remember(ctx, values.rememberEmployeeAllowed, found.login.loginId, found.user.name);
            ctx.setCookie(
              KNOWN_DEVICE_COOKIE,
              withKnownDevice({
                secret: ctx.context.secret,
                cookieValue: deviceCookie,
                accountKey,
              }),
              knownDeviceCookieAttributes(options.secureCookies === true),
            );
            return ctx.json({ redirect: false, token: session.token, user: { id: found.user.id } });
          } catch (error) {
            // Whatever went wrong, the attempt is never left as a failure against someone who did not fail.
            if (!settled) {
              await discardAttempt(db, attempt.id).catch(() => undefined);
            }
            throw error;
          }
        },
      ),

      changeTemporaryPassword: createAuthEndpoint(
        '/sign-in/change-password',
        {
          method: 'POST',
          body: z.object({
            changeTicket: z.string().min(1).max(200),
            newPassword: z.string().max(1024),
            keepSignedIn: z.boolean().optional(),
            oauth_query: z.string().optional(),
          }),
        },
        async (ctx) => {
          const { changeTicket, newPassword } = ctx.body;
          ctx.setHeader('Cache-Control', 'no-store');
          const refuse = (): never => {
            throw APIError.from('UNAUTHORIZED', CHANGE_EXPIRED);
          };
          const identifier = ticketIdentifier(changeTicket);
          const tickets = await db
            .select()
            .from(verification)
            .where(eq(verification.identifier, identifier))
            .limit(1);
          const stored = tickets[0];
          const bound = stored ? parseTicketValue(stored.value) : null;
          if (!stored || !bound || stored.expiresAt.getTime() <= Date.now()) {
            return refuse();
          }
          const organizationId = await findOrganizationIdByHost(db, hostOf(ctx));
          const rows = await loginQuery(db).where(eq(login.userId, bound.userId));
          const found = rows[0];
          // The ticket must belong to this customer's host, to this issue of the temporary password, and to a user who still has one pending.
          if (
            !found?.password ||
            organizationId === null ||
            found.login.organizationId !== organizationId ||
            found.login.disabledAt !== null ||
            !found.login.mustChange ||
            found.login.temporaryConsumedAt?.getTime() !== bound.consumedAt.getTime()
          ) {
            return refuse();
          }
          const { values } = await resolvePolicy(db, found.login.organizationId, null);
          const rules = values.password;
          let issues: PasswordIssue[];
          try {
            issues = checkNewPassword({
              password: newPassword,
              rules,
              reuse: {
                sameAsTemporary: await verifyPassword({
                  hash: found.password,
                  password: newPassword,
                }),
              },
            });
            // The history is a scrypt check for each entry, so it is read only once the cheap rules pass.
            if (
              issues.length === 0 &&
              (await inPasswordHistory(db, {
                userId: found.login.userId,
                organizationId: found.login.organizationId,
                password: newPassword,
                count: rules.historyCount,
              }))
            ) {
              issues = ['recently-used'];
            }
          } catch (error) {
            if (error instanceof HashPoolBusyError) {
              throw APIError.from('SERVICE_UNAVAILABLE', BUSY);
            }
            throw error;
          }
          const [firstIssue] = issues;
          if (firstIssue) {
            // The ticket stays valid so a typo does not cost the user the temporary password.
            // The code is the first rule not met; the message lists every one.
            throw APIError.from('BAD_REQUEST', {
              code: passwordIssueCodes[firstIssue],
              message: issues.map((issue) => passwordIssueMessage(issue, rules)).join(' '),
            });
          }

          let hash: string;
          try {
            hash = await hashPassword(newPassword);
          } catch (error) {
            if (error instanceof HashPoolBusyError) {
              throw APIError.from('SERVICE_UNAVAILABLE', BUSY);
            }
            throw error;
          }
          try {
            // One transaction: the new hash, the end of must-change and the ticket go together or not at all.
            await db.transaction(async (tx) => {
              const cleared = await tx
                .update(login)
                .set({
                  mustChange: false,
                  temporaryExpiresAt: null,
                  temporaryConsumedAt: null,
                  updatedAt: new Date(),
                })
                .where(
                  and(
                    eq(login.userId, bound.userId),
                    eq(login.mustChange, true),
                    eq(login.temporaryConsumedAt, bound.consumedAt),
                  ),
                )
                .returning({ userId: login.userId });
              const replaced = await tx
                .update(account)
                .set({ password: hash })
                .where(and(eq(account.userId, bound.userId), eq(account.providerId, 'credential')))
                .returning({ id: account.id });
              const spent = await tx
                .delete(verification)
                .where(eq(verification.identifier, identifier))
                .returning({ id: verification.id });
              if (cleared.length === 0 || replaced.length === 0 || spent.length === 0) {
                throw new ChangeRefused();
              }
            });
          } catch (error) {
            if (error instanceof ChangeRefused) {
              return refuse();
            }
            throw error;
          }
          const session = await ctx.context.internalAdapter.createSession(
            found.user.id,
            false,
            { keepSignedIn: ctx.body.keepSignedIn === true && values.keepSignedInAllowed },
            true,
          );
          // No sign-in stores this new hash again, so even `busy` means that the password was changed.
          if (!session || (await endStaleSession(db, session, { password: newPassword, hash }))) {
            throw APIError.from('UNAUTHORIZED', CHANGE_EXPIRED);
          }
          const source: AttemptSource = {
            organizationId,
            accountKey: attemptKey(ctx.context.secret, organizationId, found.login.loginKey),
            ...clientOf(ctx, options.trustedProxyHops, organizationId),
          };
          await recordSuccess(db, source, found.user.id);
          await setSessionCookie(ctx, { session, user: found.user });
          remember(ctx, values.rememberEmployeeAllowed, found.login.loginId, found.user.name);
          return ctx.json({ redirect: false, token: session.token, user: { id: found.user.id } });
        },
      ),
    },
  };
}
