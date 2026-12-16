import type { AuthorizationBrowser, TokenVault } from './sign-in/ports';

/** Public API for @loomtiq/mobile-kit. */
export const platformLibraryName = 'mobile-kit' as const;

export { ACCESS_TOKEN_REFRESH_LEAD_MS, SignInError, createSignInSession } from './sign-in/session';
export type {
  CreateSignInSessionInput,
  SignInSession,
  SignInSettings,
  SignOutResult,
} from './sign-in/session';
export type {
  AuthorizationBrowser,
  AuthorizationRedirect,
  AuthorizationSecrets,
  StoredSession,
  TokenVault,
} from './sign-in/ports';

// Device modules import Expo. Loading them with the entry would pull native modules into the Node unit tests.
export function createSecureTokenVault(): Promise<TokenVault> {
  return import('./device/secure-token-vault').then((device) => device.createSecureTokenVault());
}

export function createAuthorizationBrowser(): Promise<AuthorizationBrowser> {
  return import('./device/auth-browser').then((device) => device.createAuthorizationBrowser());
}
