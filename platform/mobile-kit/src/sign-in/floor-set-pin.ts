import {
  errorCodeOf,
  postToFloor,
  redirectOf,
  throttledError,
  type FloorRedirect,
} from './floor-sign-in';
import { SignInError, SignInErrorCode } from './sign-in-error';

const STATUS_TOO_MANY_REQUESTS = 429;

export interface PostFloorSetPinInput {
  /** The set-PIN url of the identity provider: `<issuer>/sign-in/floor/set-pin`. */
  url: string;
  /** The custom-scheme redirect the native client registered. */
  redirectUri: string;
  deviceCredential: string;
  /** The ticket the temporary PIN gave. */
  changeTicket: string;
  newPin: string;
  /** The signed query of the authorisation request this sign-in finishes. */
  signedQuery: string;
  fetchImpl: typeof fetch;
}

/**
 * Posts the new PIN. A refusal that IAM names is thrown with its own code: no PIN was set. Every
 * other failure is `pin-result-unknown`. No message or error here carries a PIN or the ticket.
 */
export async function postFloorSetPin(input: PostFloorSetPinInput): Promise<FloorRedirect> {
  try {
    const response = await postToFloor({
      url: input.url,
      fetchImpl: input.fetchImpl,
      body: {
        deviceCredential: input.deviceCredential,
        changeTicket: input.changeTicket,
        newPin: input.newPin,
        oauth_query: input.signedQuery,
      },
    });
    if (response.status === STATUS_TOO_MANY_REQUESTS) {
      throw throttledError(response);
    }
    refuseNamedAnswer(errorCodeOf(response.json));
    return redirectOf(response, input.redirectUri);
  } catch (error) {
    throw pinWasNotSet(error) ? error : pinResultUnknown();
  }
}

/** The answers after which no PIN was set, by IAM's code: a 401 with another code can come after the PIN was stored. */
function refuseNamedAnswer(answerCode: string): void {
  switch (answerCode) {
    case 'PIN_WRONG_LENGTH':
      throw new SignInError(
        SignInErrorCode.pinWrongLength,
        'The new PIN is not the length required.',
      );
    case 'PIN_TOO_SIMPLE':
      throw new SignInError(SignInErrorCode.pinTooSimple, 'The new PIN is too simple.');
    case 'PIN_SAME_AS_TEMPORARY':
      throw new SignInError(
        SignInErrorCode.pinSameAsTemporary,
        'The new PIN is the same as the temporary one.',
      );
    case 'CHANGE_EXPIRED':
      throw new SignInError(SignInErrorCode.pinChangeRefused, 'The PIN change was refused.');
    case 'ACCESS_NOT_ACTIVE':
      throw new SignInError(SignInErrorCode.accessNotActive, 'This access is not active.');
    case 'SERVER_BUSY':
      throw new SignInError(
        SignInErrorCode.serverBusy,
        'The service is busy. Try again in a moment.',
      );
  }
}

/** Without a refusal, only a lost or unreadable answer is left, and that is `provider-failed`. */
function pinWasNotSet(error: unknown): boolean {
  return error instanceof SignInError && error.code !== SignInErrorCode.providerFailed;
}

/** The new PIN was sent, and the person is not signed in: it may be set. */
export function pinResultUnknown(): SignInError {
  return new SignInError(
    SignInErrorCode.pinResultUnknown,
    'The PIN may be set, but the sign-in did not finish.',
  );
}
