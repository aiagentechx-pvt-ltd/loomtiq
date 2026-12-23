import { openSeal } from '@loomtiq/auth';
import { forgetEndedTokens, type SessionRecord } from '../infra/repository';
import { withAccessTransaction } from '../infra/transaction';
import { IAM_CLEANUP_LIMIT_MS, iamAnswerWithin } from './iam-time-limit';
import type { IdentityDirectory } from './identity';
import type { SessionDeps, SessionSubject } from './session-lifecycle';

/** What a change that ends a session needs besides the session store: IAM, to end the tokens it held. */
export interface SessionEndDeps extends SessionDeps {
  readonly identity: IdentityDirectory;
  /** The refresh token a stored session holds, or null when there is none or it cannot be read. */
  readonly refreshTokenOf: (session: SessionRecord) => string | null;
  readonly report?: (message: string) => void;
}

/**
 * Called after the end of the sessions is stored, so no session row is locked while IAM answers. A
 * failure is reported and undoes nothing: a sign-in, a sign-out or an expiry never fails over a
 * cleanup. True when IAM has ended them all, or there was none. Otherwise the ended session keeps
 * its token, and the session pass (`SessionEndPass`) tries again.
 */
export async function endTokensAtIam(
  deps: { readonly identity: IdentityDirectory; readonly report?: (message: string) => void },
  who: { tenantId: string; userId: string },
  ended: { refreshTokens: readonly string[]; reason: string },
): Promise<boolean> {
  const { refreshTokens, reason } = ended;
  if (refreshTokens.length === 0) {
    return true;
  }
  try {
    await iamAnswerWithin(
      deps.identity.endSignIns({
        organizationId: who.tenantId,
        userId: who.userId,
        refreshTokens,
      }),
      IAM_CLEANUP_LIMIT_MS,
    );
    return true;
  } catch (error) {
    deps.report?.(
      `The refresh tokens of ${refreshTokens.length} session(s) of user ${who.userId} (${reason}) could not be ended at IAM: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

export interface EndedSessions {
  /** As they were before they ended, with the refresh tokens they held. */
  sessions: readonly SessionRecord[];
  /** Refresh tokens that belong to these sessions and are not stored on them. */
  otherRefreshTokens?: readonly string[];
  /** Why they ended, for the report of a failure. */
  reason: string;
}

/**
 * Ends the refresh tokens of ended sessions at IAM, and then lets the sessions forget them. False
 * when either failed: the sessions still hold their tokens, and the session pass (`SessionEndPass`) tries again.
 */
export async function endTokensOf(
  deps: SessionEndDeps,
  who: Pick<SessionSubject, 'tenantId' | 'userId'>,
  ended: EndedSessions,
): Promise<boolean> {
  const { sessions, otherRefreshTokens = [], reason } = ended;
  if (sessions.length === 0) {
    return true;
  }
  const refreshTokens = [...refreshTokensHeldBy(deps, ended), ...otherRefreshTokens];
  if (!(await endTokensAtIam(deps, who, { refreshTokens, reason }))) {
    return false;
  }
  try {
    const ids = sessions.map((session) => session.id);
    await withAccessTransaction(deps.db, who, deps.resolver, (tx) => forgetEndedTokens(tx, ids));
    return true;
  } catch (error) {
    deps.report?.(
      `The ended session(s) of user ${who.userId} (${reason}) still hold their refresh tokens: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

/** The refresh token a stored session holds, or null when there is none or its seal cannot be opened. */
export function heldRefreshToken(session: SessionRecord, sessionKey: Buffer): string | null {
  try {
    const opened = openSeal(session.refreshTokenSeal, sessionKey);
    return typeof opened === 'string' && opened !== '' ? opened : null;
  } catch {
    // An emptied seal, or one of an earlier session key. `endTokensOf` reports the second.
    return null;
  }
}

/**
 * A seal that cannot be opened is one of an earlier session key. No later try can open it either, so
 * it is reported here and then forgotten; its token stays valid at IAM until it runs out.
 */
function refreshTokensHeldBy(deps: SessionEndDeps, ended: EndedSessions): string[] {
  return ended.sessions.flatMap((session) => {
    const token = deps.refreshTokenOf(session);
    if (token === null && session.refreshTokenSeal !== '') {
      deps.report?.(
        `The refresh token of session ${session.id} (${ended.reason}) cannot be read, so it is not ended at IAM.`,
      );
    }
    return token === null ? [] : [token];
  });
}
