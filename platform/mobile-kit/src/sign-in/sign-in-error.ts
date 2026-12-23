export const SignInErrorCode = {
  signedOut: 'signed-out',
  providerFailed: 'provider-failed',
  stateMismatch: 'state-mismatch',
  invalidSettings: 'invalid-settings',
  revokeFailed: 'revoke-failed',
  browserClosed: 'browser-closed',
  invalidLogin: 'invalid-login',
  accessNotActive: 'access-not-active',
  throttled: 'throttled',
  serverBusy: 'server-busy',
  deviceRefused: 'device-refused',
  unreachable: 'unreachable',
  pinWrongLength: 'pin-wrong-length',
  pinTooSimple: 'pin-too-simple',
  pinSameAsTemporary: 'pin-same-as-temporary',
  /** Nothing was set: the change ticket is no longer good, or too many tries were made with it. */
  pinChangeRefused: 'pin-change-refused',
  /** The new PIN was sent and no clear answer came back: it may be set. */
  pinResultUnknown: 'pin-result-unknown',
} as const;

type SignInErrorCode = (typeof SignInErrorCode)[keyof typeof SignInErrorCode];

export class SignInError extends Error {
  readonly code: SignInErrorCode;
  /** How long the service said to wait before the next try; only a `throttled` error has it. */
  readonly retryAfterSeconds: number | undefined;

  constructor(code: SignInErrorCode, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'SignInError';
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
