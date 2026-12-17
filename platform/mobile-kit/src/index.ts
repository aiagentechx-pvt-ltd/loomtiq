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

// The device adapters (secure storage, the sign-in browser) are in @loomtiq/mobile-kit/device: they
// import Expo native modules, which the Node unit tests of this entry must not load.
