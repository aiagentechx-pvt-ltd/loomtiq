import { and, eq } from 'drizzle-orm';
import { throttleAddress } from './client-address.js';
import { findLogin, type Iam } from './login.js';
import { checkCredential, HashPoolBusyError } from './password-hash.js';
import { resolvePolicy } from './policy.js';
import { account } from './schema.js';
import {
  attemptKey,
  beginAttempt,
  discardAttempt,
  finishAttempt,
  settleUnlock,
  type AttemptSource,
} from './sign-in-attempts.js';

export interface UnlockCheckInput {
  /** The organisation the caller's session belongs to. A login of another organisation never matches. */
  organizationId: string;
  userId: string;
  password: string;
  /** Where the request came from, for the throttle. */
  client: { ip: string; userAgent: string | null };
}

/**
 * `ok`: the password is the person's. `wrong`: not accepted. A wrong password, a throttled attempt,
 * a login of another organisation and a disabled login are all `wrong`, so the answer says no more.
 * `busy`: too many password checks were running and nothing was checked.
 */
export type UnlockCheckResult = 'ok' | 'wrong' | 'busy';

/**
 * Re-checks the password of a person whose session is locked. It is a sign-in check, so it is as
 * strict as one: the attempt is written as a failure before the password is checked (parallel
 * guesses count each other), the check costs the same whatever the login, and a throttled attempt is
 * checked not at all. Every exit settles the attempt: a wrong password stays a failure for the
 * security log, a throttled attempt is kept as throttled, and a busy server is not a guess and is dropped. A right
 * password is settled by `settleUnlock`: a success for the throttle, so earlier wrong guesses stop
 * counting, but already delivered, so it is never written to the audit log as a new sign-in.
 */
export async function checkUnlockPassword(
  iam: Iam,
  input: UnlockCheckInput,
): Promise<UnlockCheckResult> {
  const found = await findLogin(iam.db, input.userId);
  if (!found || found.organizationId !== input.organizationId) {
    return 'wrong';
  }
  const { throttle } = (await resolvePolicy(iam.db, input.organizationId, null)).values;
  const source: AttemptSource = {
    organizationId: input.organizationId,
    accountKey: attemptKey((await iam.auth.$context).secret, input.organizationId, found.loginKey),
    ip: throttleAddress(input.client.ip),
    userAgent: input.client.userAgent,
  };
  const attempt = await beginAttempt(iam.db, source, throttle);
  let settled = false;
  const finish = async (result: Parameters<typeof finishAttempt>[3]): Promise<void> => {
    settled = true;
    await finishAttempt(iam.db, attempt.id, source, result);
  };
  const discard = async (): Promise<void> => {
    settled = true;
    await discardAttempt(iam.db, attempt.id);
  };
  try {
    const [credential] = await iam.db
      .select({ hash: account.password })
      .from(account)
      .where(and(eq(account.userId, input.userId), eq(account.providerId, 'credential')))
      .limit(1);
    const verified = await checkCredential({
      stored: credential?.hash ?? null,
      password: input.password,
      skip: attempt.throttled,
    });
    if (attempt.throttled) {
      await finish({ outcome: 'throttled', category: 'throttled', userId: input.userId });
      return 'wrong';
    }
    if (!verified || found.disabledAt !== null) {
      await finish({
        outcome: 'failure',
        category: 'wrong-unlock-password',
        userId: input.userId,
      });
      return 'wrong';
    }
    // A right password clears the earlier wrong guesses, as a sign-in does. The row is already
    // delivered, so the audit drain does not write it as a new login.
    settled = true;
    await settleUnlock(iam.db, attempt.id, input.userId);
    return 'ok';
  } catch (error) {
    if (error instanceof HashPoolBusyError) {
      await discard();
      return 'busy';
    }
    throw error;
  } finally {
    if (!settled) {
      // An error before the answer: nothing was learnt, so it is not a guess.
      await discardAttempt(iam.db, attempt.id).catch(() => undefined);
    }
  }
}
