import { APIError, createAuthEndpoint } from 'better-auth/api';
import { and, eq, isNull, lt } from 'drizzle-orm';
import * as z from 'zod';
import { throttleAddress } from './client-address.js';
import type { IamDatabase } from './db.js';
import { requestOrigin } from './floor-session.js';
import { floorSessionOf, isPastLimits, type FloorSession } from './floor-session-limits.js';
import { createRequestLimiter } from './public-sign-in.js';
import { storedRefreshToken } from './revoke-user.js';
import { oauthRefreshToken, session } from './schema.js';

const FLOOR_ACTIVITY_PATH = '/floor/activity';

/** One answer for a bad body, a token that is unknown or used, and a session that is over or not a floor session. */
const NO_FLOOR_SESSION = {
  code: 'NO_FLOOR_SESSION',
  message: 'This is not the token of a floor session that is still running.',
} as const;

const RATE_LIMITED = {
  code: 'RATE_LIMITED',
  message: 'Too many activity reports. Try again in a minute.',
} as const;

const MILLISECONDS_PER_SECOND = 1000;
const TOKEN_MAX_LENGTH = 512;
/** Far above any policy's idle time: such a report is refused by the limits, not by its size. */
const LONGEST_IDLE_SECONDS = 24 * 60 * 60;

const activityBody = z.object({
  refreshToken: z.string().min(1).max(TOKEN_MAX_LENGTH),
  idleSeconds: z.number().int().min(0).max(LONGEST_IDLE_SECONDS),
});

/** Handhelds of a site can share one address, and each reports up to twice a minute: this is 500 of them. */
const REPORTS_PER_MINUTE = 1000;
const RETRY_AFTER_SECONDS = '60';
/** With no client address (the server always sets the peer), every such report shares one bucket. */
const NO_ADDRESS_KEY = 'unknown:floor-activity';

/**
 * Lifts the library's own limit for this path. That one reads no peer address, so all handhelds
 * could share one count, and it starts again only after a pause that steady reports never make.
 * `floorActivity` has its own limit.
 */
export const NO_LIBRARY_LIMIT = {
  pathMatcher: (path: string) => path === FLOOR_ACTIVITY_PATH,
  window: 1,
  max: Number.MAX_SAFE_INTEGER,
};

/** The running floor session of a refresh token that was not used or revoked yet. */
async function runningFloorSession(
  db: IamDatabase,
  refreshToken: string,
  now: Date,
): Promise<FloorSession | undefined> {
  const [unused] = await db
    .select({ id: oauthRefreshToken.id })
    .from(oauthRefreshToken)
    .where(
      and(
        eq(oauthRefreshToken.token, storedRefreshToken(refreshToken)),
        isNull(oauthRefreshToken.revoked),
        isNull(oauthRefreshToken.rotatedAt),
      ),
    );
  const floorSession = unused && (await floorSessionOf(db, refreshToken));
  return floorSession && !(await isPastLimits(db, floorSession, now)) ? floorSession : undefined;
}

function refuse(): never {
  throw APIError.from('UNAUTHORIZED', NO_FLOOR_SESSION);
}

/**
 * `POST /api/auth/floor/activity`: the field app says how long ago the person at a floor device last
 * did something, and the idle time of the session starts again from there (#641). It sends an age,
 * because its clock can be wrong; an age is never negative, so no report claims activity in the
 * future. A report never moves the last activity back, and never brings back a session that is past
 * a limit: ending that one is left to the next refresh. The token travels in the body, never the
 * URL. The per-address limit runs before any database work.
 */
export function floorActivity(db: IamDatabase, options: { trustedProxyHops: number }) {
  // One limiter for the plugin's life: a limiter made per request would count nothing.
  const allow = createRequestLimiter({ limit: REPORTS_PER_MINUTE });
  return createAuthEndpoint(
    FLOOR_ACTIVITY_PATH,
    {
      method: 'POST',
      // Parsed in the handler, so a bad body is the same 401 as an unknown token.
      body: z.record(z.string(), z.unknown()),
    },
    async (ctx) => {
      ctx.setHeader('Cache-Control', 'no-store');
      const { address } = requestOrigin(ctx, options);
      if (!allow(address === null ? NO_ADDRESS_KEY : throttleAddress(address))) {
        throw new APIError('TOO_MANY_REQUESTS', RATE_LIMITED, {
          'Cache-Control': 'no-store',
          'Retry-After': RETRY_AFTER_SECONDS,
        });
      }
      const report = activityBody.safeParse(ctx.body);
      if (!report.success) {
        return refuse();
      }
      const now = new Date();
      const floorSession = await runningFloorSession(db, report.data.refreshToken, now);
      if (!floorSession) {
        return refuse();
      }
      const activeAt = new Date(now.getTime() - report.data.idleSeconds * MILLISECONDS_PER_SECOND);
      await db
        .update(session)
        .set({ lastActiveAt: activeAt })
        .where(and(eq(session.id, floorSession.id), lt(session.lastActiveAt, activeAt)));
      return ctx.json({ recorded: true });
    },
  );
}
