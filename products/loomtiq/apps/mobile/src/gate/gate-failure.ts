import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';

/** Why a read of the gate failed, in the guard's words; `forbiddenKey` names what they may not see. */
export function gateFailureKey(error: unknown, forbiddenKey: MessageKey): MessageKey {
  const kind = error instanceof FieldApiError ? error.kind : undefined;
  if (kind === FieldApiErrorKind.unreachable) return 'floor.off.needsNetwork';
  if (kind === FieldApiErrorKind.forbidden) return forbiddenKey;
  return 'floor.gate.list.failed';
}
