import type { AuthorizationSecrets } from './ports';

const OIDC_SCOPE = 'openid offline_access';
const CODE_CHALLENGE_METHOD = 'S256';
/** A shared device must not reuse the previous person's identity-provider cookie. */
const PROMPT_LOGIN = 'login';

export interface AuthorizationRequestSettings {
  clientId: string;
  redirectUri: string;
  audience: string;
}

export function authorizationUrl(
  authorizationEndpoint: string,
  settings: AuthorizationRequestSettings,
  secrets: AuthorizationSecrets,
): string {
  const url = new URL(authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', settings.clientId);
  url.searchParams.set('redirect_uri', settings.redirectUri);
  url.searchParams.set('scope', OIDC_SCOPE);
  url.searchParams.set('code_challenge', secrets.codeChallenge);
  url.searchParams.set('code_challenge_method', CODE_CHALLENGE_METHOD);
  url.searchParams.set('state', secrets.state);
  url.searchParams.set('nonce', secrets.nonce);
  url.searchParams.set('resource', settings.audience);
  url.searchParams.set('prompt', PROMPT_LOGIN);
  return url.href;
}
