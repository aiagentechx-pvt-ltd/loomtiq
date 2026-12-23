import { useRef, useState } from 'react';
import type {
  IdentityCheckInput,
  ResetPasswordInput,
  TemporaryPasswordIssue,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { translate, type MessageKey } from '@loomtiq/ui/shell';
import type { AdminResult, UserAdminApi } from './admin-api';

/** The screen shows the message only; the code is the one a client-side refusal carries. */
function notShown(messageKey: MessageKey): AdminResult<never> {
  return { ok: false, failure: { code: 'WRITE-001', message: translate(messageKey) } };
}

/**
 * Issues a temporary password; the button stays disabled while `issuing`. A retry of the same person
 * and check sends the first body again, so a lost answer never resets the password twice. The whole
 * body is kept, not only its id as `useIntentCommandId` does: the time of check is new on every
 * press, and the same id with another body is refused.
 */
export function usePasswordReset(api: Pick<UserAdminApi, 'resetPassword'>) {
  const intent = useRef<{ key: string; body: ResetPasswordInput } | null>(null);
  const [issuing, setIssuing] = useState(false);

  function bodyFor(userId: string, identityCheck: IdentityCheckInput): ResetPasswordInput {
    const key = JSON.stringify([userId, identityCheck.checkedBy, identityCheck.method]);
    if (intent.current?.key !== key) {
      intent.current = { key, body: { commandId: newCommandId(), identityCheck } };
    }
    return intent.current.body;
  }

  /** The next press is a new intent: the server answered the command, or the record closed. */
  function finish() {
    intent.current = null;
  }

  async function issue(
    userId: string,
    identityCheck: IdentityCheckInput,
  ): Promise<AdminResult<TemporaryPasswordIssue>> {
    setIssuing(true);
    try {
      const result = await api.resetPassword(userId, bodyFor(userId, identityCheck));
      // The server may have stored the command before this failure, so a retry repeats it.
      if (!result.ok) {
        return result;
      }
      finish();
      return result.data
        ? { ok: true, ['data']: result.data }
        : notShown('access.resetPassword.replayed');
    } catch {
      return notShown('access.resetPassword.failed');
    } finally {
      setIssuing(false);
    }
  }

  return { issuing, issue, finish };
}
