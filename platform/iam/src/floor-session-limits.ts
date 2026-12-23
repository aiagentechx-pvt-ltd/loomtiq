import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import { and, eq, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import type { IamDatabase } from './db.js';
import { resolvePolicy } from './policy.js';
import { TOKEN_PATH } from './refresh-grace.js';
import { endSessions, storedRefreshToken } from './revoke-user.js';
import { floorDevice, oauthRefreshToken, session } from './schema.js';

/** How long every client's access token lives (`auth.ts`), not only the field app's. */
export const ACCESS_TOKEN_LIFETIME_SECONDS = 15 * 60;

/**
 * How long after `idleMinutes` the service still accepts the session (owner's decision on #641). It
 * covers the time until the app's last report of activity arrives (`floor-activity.ts`).
 */
export const IDLE_GRACE_SECONDS = 60;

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

const floorSessionColumns = {
  id: session.id,
  createdAt: session.createdAt,
  expiresAt: session.expiresAt,
  lastActiveAt: session.lastActiveAt,
  organizationId: floorDevice.organizationId,
};

export interface FloorSession {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  lastActiveAt: Date | null;
  organizationId: string;
}

/** The floor session a refresh token belongs to, or undefined for any other session's token. */
export async function floorSessionOf(
  db: IamDatabase,
  refreshToken: string,
): Promise<FloorSession | undefined> {
  const [found] = await db
    .select(floorSessionColumns)
    .from(oauthRefreshToken)
    .innerJoin(session, eq(session.id, oauthRefreshToken.sessionId))
    .innerJoin(floorDevice, eq(floorDevice.id, session.deviceId))
    .where(eq(oauthRefreshToken.token, storedRefreshToken(refreshToken)));
  return found;
}

/**
 * Whether the session is older than its absolute limit, or its person did nothing for longer than
 * `idleMinutes` plus the grace. A refresh is not activity: the app can refresh with nobody there.
 */
export async function isPastLimits(
  db: IamDatabase,
  floorSession: FloorSession,
  now: Date,
): Promise<boolean> {
  if (floorSession.expiresAt <= now) {
    return true;
  }
  const { values } = await resolvePolicy(db, floorSession.organizationId, 'mobile');
  const allowedMs =
    values.idleMinutes * MILLISECONDS_PER_MINUTE + IDLE_GRACE_SECONDS * MILLISECONDS_PER_SECOND;
  // A session from before activity was kept has only its start.
  const activeAt = floorSession.lastActiveAt ?? floorSession.createdAt;
  return now.getTime() - activeAt.getTime() > allowedMs;
}

async function endIfPastLimits(db: IamDatabase, refreshToken: string): Promise<void> {
  const floorSession = await floorSessionOf(db, refreshToken);
  if (floorSession && (await isPastLimits(db, floorSession, new Date()))) {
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
