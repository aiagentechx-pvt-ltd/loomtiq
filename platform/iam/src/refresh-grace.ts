import { createAuthMiddleware } from 'better-auth/api';
import { stripAccessTokenAuthorizationScheme } from 'better-auth/oauth2';
import { eq, or } from 'drizzle-orm';
import { z } from 'zod';
import type { IamDatabase } from './db.js';
import { storedRefreshToken } from './revoke-user.js';
import { oauthRefreshToken } from './schema.js';

/**
 * How long the field app may send a rotated refresh token again and get the same answer, when the
 * first answer was lost on the way (ADR-0023 A2). Every other client has no such window.
 */
export const NATIVE_REFRESH_REUSE_SECONDS = 60;

/** The refresh token ends at its first use. */
export const NO_REFRESH_REUSE_SECONDS = 0;

export const TOKEN_PATH = '/oauth2/token';
export const REVOKE_PATH = '/oauth2/revoke';

const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded';

const nativeRefreshSchema = z.object({
  grant_type: z.literal('refresh_token'),
  client_id: z.string(),
  refresh_token: z.string(),
  // With an assertion the provider may take the client from there instead of from `client_id`.
  client_assertion: z.undefined().optional(),
  client_assertion_type: z.undefined().optional(),
});
const revokeRequestSchema = z.object({ token: z.string() });

interface TokenRequest {
  path: string;
  body: unknown;
  contentType: string | null;
  authorization: string | null;
}

/**
 * The refresh token of the request, only when the provider is sure to take the native client from
 * the same body; otherwise null. The provider reads an Authorization header before the body, and
 * reads the text again as a form: a content type that also passes as JSON would give it another
 * client than the one read here.
 */
export function nativeRefreshToken(request: TokenRequest, nativeClientId: string): string | null {
  if (request.path !== TOKEN_PATH || request.authorization) {
    return null;
  }
  const mediaType = request.contentType?.split(';')[0]?.trim().toLowerCase();
  if (mediaType !== FORM_CONTENT_TYPE) {
    return null;
  }
  const parsed = nativeRefreshSchema.safeParse(request.body);
  return parsed.success && parsed.data.client_id === nativeClientId
    ? parsed.data.refresh_token
    : null;
}

/** Whatever the request says, only a token issued to the client gets the window. */
async function wasIssuedTo(db: IamDatabase, token: string, clientId: string): Promise<boolean> {
  const [presented] = await db
    .select({ clientId: oauthRefreshToken.clientId })
    .from(oauthRefreshToken)
    .where(eq(oauthRefreshToken.token, storedRefreshToken(token)))
    .limit(1);
  return presented?.clientId === clientId;
}

/** The whole rule: the request is the native client's, and so is the token it presents. */
export async function getsReuseWindow(
  db: IamDatabase,
  request: Parameters<typeof nativeRefreshToken>[0],
  nativeClientId: string,
): Promise<boolean> {
  const token = nativeRefreshToken(request, nativeClientId);
  return token !== null && (await wasIssuedTo(db, token, nativeClientId));
}

/**
 * Closes the reuse window of every refresh token of the sign-in that `token` belongs to, the token
 * itself included. Rotation carries the authorization code id over, so it names one sign-in: the
 * person's other devices keep theirs.
 */
async function closeReuseWindows(db: IamDatabase, token: string): Promise<void> {
  const [presented] = await db
    .select({
      id: oauthRefreshToken.id,
      authorizationCodeId: oauthRefreshToken.authorizationCodeId,
      sessionId: oauthRefreshToken.sessionId,
    })
    .from(oauthRefreshToken)
    .where(eq(oauthRefreshToken.token, storedRefreshToken(token)))
    .limit(1);
  if (!presented) {
    return;
  }
  await db
    .update(oauthRefreshToken)
    .set({ rotationReplayExpiresAt: null, rotationReplayResponse: null })
    .where(or(eq(oauthRefreshToken.id, presented.id), sameSignIn(presented)));
}

function sameSignIn(presented: { authorizationCodeId: string | null; sessionId: string | null }) {
  if (presented.authorizationCodeId) {
    return eq(oauthRefreshToken.authorizationCodeId, presented.authorizationCodeId);
  }
  return presented.sessionId ? eq(oauthRefreshToken.sessionId, presented.sessionId) : undefined;
}

export interface RefreshGraceInput {
  db: IamDatabase;
  /** Undefined when no native client is configured: then no request gets the window. */
  nativeClientId: string | undefined;
  /** Answers a token request with the reuse window switched on. */
  answerWithReuse: (request: Request) => Promise<Response>;
}

/**
 * The before hook of the strict provider. It hands the field app's token requests to the provider
 * with the window, and closes the windows of a sign-in before one of its tokens is revoked. An
 * error here fails the request, so sign-out never succeeds with a window left open.
 */
export function refreshGraceHook(input: RefreshGraceInput) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path === REVOKE_PATH) {
      const revoke = revokeRequestSchema.safeParse(ctx.body);
      if (revoke.success) {
        // The provider strips a "Bearer " prefix before it looks the token up, so this does too.
        await closeReuseWindows(input.db, stripAccessTokenAuthorizationScheme(revoke.data.token));
      }
      return;
    }
    // An in-process call has no request; it stays with the strict provider.
    if (!ctx.request || input.nativeClientId === undefined) {
      return;
    }
    const request = {
      path: ctx.path,
      body: ctx.body,
      contentType: ctx.request.headers.get('content-type'),
      authorization: ctx.request.headers.get('authorization'),
    };
    if (!(await getsReuseWindow(input.db, request, input.nativeClientId))) {
      return;
    }
    return input.answerWithReuse(ctx.request);
  });
}
