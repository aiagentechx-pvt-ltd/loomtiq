import { and, eq } from 'drizzle-orm';
import { throttleAddress } from './client-address.js';
import { findLogin, type Iam } from './login.js';
import { hashPassword, HashPoolBusyError, verifyPassword } from './password-hash.js';
import { inPasswordHistory, rememberPassword } from './password-history.js';
import {
  checkNewPassword,
  passwordIssueMessage,
  type PasswordIssue,
  type PasswordRules,
} from './password-policy.js';
import { resolvePolicy } from './policy.js';
import { revokeOtherSessions } from './revoke-user.js';
import { account } from './schema.js';
import {
  attemptKey,
  beginAttempt,
  discardAttempt,
  finishAttempt,
  type AttemptSource,
} from './sign-in-attempts.js';

export type PasswordChangeFailure = 'user-missing' | 'current-password' | 'rules' | 'busy';

/**
 * Why a change was refused. `current-password` says only that the current password was not
 * accepted: a wrong one and a throttled attempt look the same. `rules` lists every rule not met.
 */
export class PasswordChangeError extends Error {
  constructor(
    readonly code: PasswordChangeFailure,
    message: string,
    readonly issues: readonly { issue: PasswordIssue; message: string }[] = [],
  ) {
    super(message);
    this.name = 'PasswordChangeError';
  }
}

export interface ChangePasswordInput {
  userId: string;
  currentPassword: string;
  newPassword: string;
  /**
   * The refresh token of the session the person is using, which stays signed in. Every other
   * session and token ends. Without it, they all end.
   */
  keepRefreshToken: string | null;
  /** Where the request came from, for the throttle. */
  client: { ip: string; userAgent: string | null };
}

/**
 * Changes a signed-in person's password. The current password is checked first and a wrong one
 * counts against the same throttle as a wrong password at sign-in, so a stolen session is not a
 * way to guess it. Then every rule is checked and all that fail are reported together: length,
 * character rules, the current password, and the last `password.historyCount` passwords. The
 * outgoing hash goes into the history and the new hash replaces it in one transaction. Other
 * sessions end after it commits.
 */
export async function changePassword(iam: Iam, input: ChangePasswordInput): Promise<void> {
  const found = await findLogin(iam.db, input.userId);
  if (!found) {
    throw new PasswordChangeError('user-missing', 'The sign-in account was not found.');
  }
  const organizationId = found.organizationId;
  const { password: policy, throttle } = (await resolvePolicy(iam.db, organizationId, null)).values;
  const source: AttemptSource = {
    organizationId,
    accountKey: attemptKey((await iam.auth.$context).secret, organizationId, found.loginKey),
    ip: throttleAddress(input.client.ip),
    userAgent: input.client.userAgent,
  };
  const refuseCurrent = (): never => {
    throw new PasswordChangeError('current-password', 'The current password is not correct.');
  };
  // Written as a failure before the password is checked, so parallel guesses count each other.
  const attempt = await beginAttempt(iam.db, source, throttle);
  if (attempt.throttled) {
    // Nothing is checked: a throttled attempt costs the server nothing, and says no more than a wrong one.
    await finishAttempt(iam.db, attempt.id, source, {
      outcome: 'throttled',
      category: 'throttled',
      userId: input.userId,
    });
    return refuseCurrent();
  }
  try {
    const [credential] = await iam.db
      .select({ hash: account.password })
      .from(account)
      .where(and(eq(account.userId, input.userId), eq(account.providerId, 'credential')))
      .limit(1);
    const storedHash = credential?.hash ?? null;
    if (
      storedHash === null ||
      !(await verifyPassword({ hash: storedHash, password: input.currentPassword }))
    ) {
      await finishAttempt(iam.db, attempt.id, source, {
        outcome: 'failure',
        category: 'wrong-current-password',
        userId: input.userId,
      });
      return refuseCurrent();
    }
    // The current password was right: this was not a guess, whatever else is wrong.
    await discardAttempt(iam.db, attempt.id);

    const rules: PasswordRules = policy;
    let issues = checkNewPassword({
      password: input.newPassword,
      rules,
      reuse: {
        sameAsCurrent:
          input.newPassword.normalize('NFKC') === input.currentPassword.normalize('NFKC'),
      },
    });
    // The history is a scrypt check for each entry, so it is read only once the cheap rules pass.
    if (
      issues.length === 0 &&
      (await inPasswordHistory(iam.db, {
        userId: input.userId,
        organizationId,
        password: input.newPassword,
        count: policy.historyCount,
      }))
    ) {
      issues = ['recently-used'];
    }
    if (issues.length > 0) {
      throw new PasswordChangeError(
        'rules',
        'The new password does not meet the rules.',
        issues.map((issue) => ({ issue, message: passwordIssueMessage(issue, rules) })),
      );
    }

    const hash = await hashPassword(input.newPassword);
    const now = new Date();
    await iam.db.transaction(async (tx) => {
      const replaced = await tx
        .update(account)
        .set({ password: hash, updatedAt: now })
        .where(
          and(
            eq(account.userId, input.userId),
            eq(account.providerId, 'credential'),
            eq(account.password, storedHash),
          ),
        )
        .returning({ id: account.id });
      if (replaced.length === 0) {
        // The password changed between the check and the write: a second change won.
        throw new PasswordChangeError('current-password', 'The current password is not correct.');
      }
      await rememberPassword(tx, {
        userId: input.userId,
        organizationId,
        hash: storedHash,
        count: policy.historyCount,
        at: now,
      });
    });
  } catch (error) {
    if (error instanceof HashPoolBusyError) {
      await discardAttempt(iam.db, attempt.id);
      throw new PasswordChangeError('busy', 'Too many password checks are in progress.');
    }
    throw error;
  }
  await revokeOtherSessions(iam, input.userId, input.keepRefreshToken);
}
