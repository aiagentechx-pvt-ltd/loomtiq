import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';

/** Which of the delivery's reads failed: only the receipt's refusal says the person may not see deliveries. */
export type DeliveryRead = 'receipt' | 'packages';

/** What a failed read of the delivery says: no network, sign-in ended, no right, not found, or "could not be loaded". */
export function readFailureKey(error: unknown, read: DeliveryRead): MessageKey {
  if (!(error instanceof FieldApiError)) return 'floor.receive.detail.failed';
  switch (error.kind) {
    case FieldApiErrorKind.unreachable:
      return 'floor.off.needsNetwork';
    case FieldApiErrorKind.signedOut:
      return 'floor.receive.action.signedOut';
    case FieldApiErrorKind.forbidden:
      return read === 'receipt' ? 'floor.receive.forbidden' : 'floor.receive.detail.failed';
    case FieldApiErrorKind.notFound:
      return 'floor.receive.detail.notFound';
    default:
      return 'floor.receive.detail.failed';
  }
}

/** Whether a read failed because the server could not be reached: the one failure that reading again by itself can heal. */
export const failedForNetwork = (error: unknown): boolean =>
  error instanceof FieldApiError && error.kind === FieldApiErrorKind.unreachable;

/**
 * What the screen says when the receipt could not be read again after a pause or resume. An action
 * the server applied is said to be saved; one it refused was not, so the refusal is what is said.
 */
export function rereadFailureKey(error: unknown, actionSaved: boolean): MessageKey {
  if (error instanceof FieldApiError && error.kind === FieldApiErrorKind.signedOut) {
    return 'floor.receive.action.signedOut';
  }
  return actionSaved ? 'floor.receive.rereadFailed.saved' : 'floor.receive.rereadFailed';
}
