import type { AuthorizationRequestSettings } from './authorization-request';

export function authorizationCodeBody(
  settings: AuthorizationRequestSettings,
  code: string,
  codeVerifier: string,
): URLSearchParams {
  const body = new URLSearchParams();
  body.set('grant_type', 'authorization_code');
  body.set('client_id', settings.clientId);
  body.set('redirect_uri', settings.redirectUri);
  body.set('code', code);
  body.set('code_verifier', codeVerifier);
  body.set('resource', settings.audience);
  return body;
}

export function refreshTokenBody(
  settings: AuthorizationRequestSettings,
  refreshToken: string,
): URLSearchParams {
  const body = new URLSearchParams();
  body.set('grant_type', 'refresh_token');
  body.set('client_id', settings.clientId);
  body.set('refresh_token', refreshToken);
  body.set('resource', settings.audience);
  return body;
}

export function revokeBody(clientId: string, refreshToken: string): URLSearchParams {
  const body = new URLSearchParams();
  body.set('token', refreshToken);
  body.set('token_type_hint', 'refresh_token');
  body.set('client_id', clientId);
  return body;
}
