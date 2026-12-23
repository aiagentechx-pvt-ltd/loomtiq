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
} as const;

type SignInErrorCode = (typeof SignInErrorCode)[keyof typeof SignInErrorCode];

export class SignInError extends Error {
  readonly code: SignInErrorCode;

  constructor(code: SignInErrorCode, message: string) {
    super(message);
    this.name = 'SignInError';
    this.code = code;
  }
}
