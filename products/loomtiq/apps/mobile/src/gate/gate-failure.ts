import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';

/** Why a read of the gate failed, in the guard's words; the keys name what was read. */
export function gateFailureKey(
  error: unknown,
  keys: { forbidden: MessageKey; failed: MessageKey },
): MessageKey {
  const kind = error instanceof FieldApiError ? error.kind : undefined;
  if (kind === FieldApiErrorKind.unreachable) return 'floor.off.needsNetwork';
  if (kind === FieldApiErrorKind.forbidden) return keys.forbidden;
  return keys.failed;
}

/** The words for a read of the register. */
export const REGISTER_FAILURE = {
  forbidden: 'floor.gate.list.forbidden',
  failed: 'floor.gate.list.failed',
} as const;
