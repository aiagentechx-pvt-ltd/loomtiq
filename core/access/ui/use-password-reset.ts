import { useRef, useState } from 'react';
import type {
  IdentityCheckInput,
  ResetPasswordInput,
  TemporaryPasswordIssue,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { translate, type MessageKey } from '@loomtiq/ui/shell';
import type { AdminResult, UserAdminApi } from './admin-api';

function notShown(messageKey: MessageKey): AdminResult<never> {
  return { ok: false, failure: { code: 'WRITE-001', message: translate(messageKey) } };
}

/**
 * Issues a temporary password, one request at a time. A retry of the same person and check sends the
 * first body again, its time of check included, so a lost answer never resets the password twice.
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

  async function issue(
    userId: string,
    identityCheck: IdentityCheckInput,
  ): Promise<AdminResult<TemporaryPasswordIssue>> {
    setIssuing(true);
    try {
      const result = await api.resetPassword(userId, bodyFor(userId, identityCheck));
      if (!result.ok) {
        return result;
      }
      // Answered, so the next press is a new intent.
      intent.current = null;
      return result.data
        ? { ok: true, ['data']: result.data }
        : notShown('access.resetPassword.replayed');
    } catch {
      return notShown('access.resetPassword.failed');
    } finally {
      setIssuing(false);
    }
  }

  return { issuing, issue };
}
