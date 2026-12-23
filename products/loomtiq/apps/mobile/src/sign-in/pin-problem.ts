import type { MessageKey } from '@loomtiq/i18n';
import { SignInError, SignInErrorCode } from '@loomtiq/mobile-kit';

/** Why a PIN did not work, in words for the person, and how long the pad must stay off. */
export interface PinProblem {
  messageKey: MessageKey;
  waitSeconds?: number;
}

/** The wait when the service refuses more tries without naming one: its limit counts per minute. */
const DEFAULT_WAIT_SECONDS = 60;

const SIGN_IN_MESSAGES = new Map<SignInError['code'], MessageKey>([
  [SignInErrorCode.invalidLogin, 'floor.pin.wrong'],
  [SignInErrorCode.accessNotActive, 'floor.pin.notActive'],
  [SignInErrorCode.throttled, 'floor.pin.tryLater'],
]);

const NEW_PIN_MESSAGES = new Map<SignInError['code'], MessageKey>([
  [SignInErrorCode.pinWrongLength, 'floor.enrol.wrongLength'],
  [SignInErrorCode.pinTooSimple, 'floor.enrol.tooSimple'],
  [SignInErrorCode.pinSameAsTemporary, 'floor.enrol.sameAsTemporary'],
  [SignInErrorCode.pinChangeRefused, 'floor.enrol.refused'],
  [SignInErrorCode.accessNotActive, 'floor.pin.notActive'],
  [SignInErrorCode.throttled, 'floor.pin.tryLater'],
]);

export function hasSignInErrorCode(error: unknown, code: SignInError['code']): boolean {
  return error instanceof SignInError && error.code === code;
}

function problemFrom(
  error: unknown,
  messages: Map<SignInError['code'], MessageKey>,
  otherwise: MessageKey,
): PinProblem {
  if (!(error instanceof SignInError)) {
    return { messageKey: otherwise };
  }
  const messageKey = messages.get(error.code) ?? otherwise;
  return error.code === SignInErrorCode.throttled
    ? { messageKey, waitSeconds: error.retryAfterSeconds ?? DEFAULT_WAIT_SECONDS }
    : { messageKey };
}

/** Never says which part was wrong: the service gives one answer for the badge, the code and the PIN. */
export function signInProblem(error: unknown): PinProblem {
  return problemFrom(error, SIGN_IN_MESSAGES, 'floor.pin.notFinished');
}

export function newPinProblem(error: unknown): PinProblem {
  return problemFrom(error, NEW_PIN_MESSAGES, 'floor.enrol.notSaved');
}
