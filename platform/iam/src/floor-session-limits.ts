import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import { and, eq, isNotNull, max } from 'drizzle-orm';
import { z } from 'zod';
import type { IamDatabase } from './db.js';
import { resolvePolicy } from './policy.js';
import { TOKEN_PATH } from './refresh-grace.js';
import { endSessions, storedRefreshToken } from './revoke-user.js';
import { floorDevice, oauthRefreshToken, session } from './schema.js';

/** How long every client's access token lives (`auth.ts`), not only the field app's. */
export const ACCESS_TOKEN_LIFETIME_SECONDS = 15 * 60;

const MILLISECONDS_PER_SECOND = 1000;
const MILLISECONDS_PER_MINUTE = 60_000;

/** Where a floor session's cookie still counts: these only end the session, and never extend it. */
const SIGN_OUT_PATHS: ReadonlySet<string> = new Set([
  '/sign-out',
  '/oauth2/end-session',
  '/oauth2/end-session/confirm',
]);

/**
 * Any token request that names a refresh token, whatever its grant type says: the provider trims the
 * grant type after this hook, so a check of it here could be passed by with a space.
 */
const refreshRequestSchema = z.object({ refresh_token: z.string() });

/** The floor session a refresh token belongs to, or undefined for any other session's token. */
async function floorSessionOf(db: IamDatabase, refreshToken: string) {
  const [found] = await db
    .select({
      id: session.id,
      expiresAt: session.expiresAt,
      organizationId: floorDevice.organizationId,
    })
    .from(oauthRefreshToken)
    .innerJoin(session, eq(session.id, oauthRefreshToken.sessionId))
    .innerJoin(floorDevice, eq(floorDevice.id, session.deviceId))
    .where(eq(oauthRefreshToken.token, storedRefreshToken(refreshToken)));
  return found;
}

/**
 * Whether nobody has refreshed the session for longer than an access token lives plus
 * `idleMinutes`. `idleMinutes` alone would sign out people who are working, because their app only
 * refreshes when the access token is nearly over; the app's own timer normally signs out sooner.
 * The newest token of the session counts, not the presented one: that may be a retry of an old one.
 */
async function isIdle(
  db: IamDatabase,
  floorSession: { id: string; organizationId: string },
  now: Date,
): Promise<boolean> {
  const { values } = await resolvePolicy(db, floorSession.organizationId, 'mobile');
  const [newest] = await db
    .select({ refreshedAt: max(oauthRefreshToken.createdAt) })
    .from(oauthRefreshToken)
    .where(eq(oauthRefreshToken.sessionId, floorSession.id));
  // The tokens went since the session was read, so nothing can refresh it any more: it ends here too.
  if (!newest?.refreshedAt) {
    return true;
  }
  const allowedMs =
    ACCESS_TOKEN_LIFETIME_SECONDS * MILLISECONDS_PER_SECOND +
    values.idleMinutes * MILLISECONDS_PER_MINUTE;
  return now.getTime() - newest.refreshedAt.getTime() > allowedMs;
}

async function endIfPastLimits(db: IamDatabase, refreshToken: string): Promise<void> {
  const floorSession = await floorSessionOf(db, refreshToken);
  if (!floorSession) {
    return;
  }
  const now = new Date();
  if (floorSession.expiresAt <= now || (await isIdle(db, floorSession, now))) {
    await endSessions(db, [floorSession.id]);
  }
}

async function isFloorSession(db: IamDatabase, sessionToken: string): Promise<boolean> {
  const [found] = await db
    .select({ id: session.id })
    .from(session)
    .where(and(eq(session.token, sessionToken), isNotNull(session.deviceId)));
  return found !== undefined;
}

/**
 * The limits of a session made at a floor device; every other session is left as it is.
 *
 * - A refresh past the absolute or idle limit ends the session with its tokens first. The provider
 *   then does not find the token and answers its own `invalid_grant`, which signs the app out.
 * - Its cookie is dropped from every request that is not a sign-out. With it, Better Auth would move
 *   `expiresAt` on at any read, and any route that sets the session cookie would finish a new
 *   authorisation request, so the person would get a code without a PIN.
 */
export function floorSessionLimits(db: IamDatabase): BetterAuthPlugin {
  return {
    id: 'floor-session-limits',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === TOKEN_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const request = refreshRequestSchema.safeParse(ctx.body);
            if (request.success) {
              await endIfPastLimits(db, request.data.refresh_token);
            }
          }),
        },
        {
          // A call with no path is not a sign-out, so it loses the cookie too.
          matcher: (ctx) => ctx.path === undefined || !SIGN_OUT_PATHS.has(ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            const sessionToken = await ctx.getSignedCookie(
              ctx.context.authCookies.sessionToken.name,
              ctx.context.secret,
            );
            if (!sessionToken || !(await isFloorSession(db, sessionToken))) {
              return;
            }
            // Better Auth sets these headers over the request's own, so only the cookie changes. It
            // must be there and empty: a header left out keeps its old value.
            return { context: { headers: new Headers({ cookie: '' }) } };
          }),
        },
      ],
    },
  };
}
