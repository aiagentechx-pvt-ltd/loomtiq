import type { SessionEnd } from '../domain/session-state';
import { IAM_CLEANUP_LIMIT_MS, iamAnswerWithin } from './iam-time-limit';
import type { IdentityDirectory } from './identity';

/**
 * Called after the end of the sessions is stored, so no session row is locked while IAM answers. A
 * failure is reported and undoes nothing: a sign-in, a sign-out or an expiry never fails over a
 * cleanup. The product no longer holds the tokens then (the same if the process stops just before
 * this call), so they live until they expire at IAM.
 */
export async function endTokensAtIam(
  deps: { readonly identity: IdentityDirectory; readonly report?: (message: string) => void },
  who: { tenantId: string; userId: string },
  ended: { refreshTokens: readonly string[]; reason: SessionEnd | 'signed-out' },
): Promise<void> {
  const { refreshTokens, reason } = ended;
  if (refreshTokens.length === 0) {
    return;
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
  } catch (error) {
    deps.report?.(
      `The refresh tokens of ${refreshTokens.length} session(s) of user ${who.userId} (${reason}) could not be ended at IAM: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
