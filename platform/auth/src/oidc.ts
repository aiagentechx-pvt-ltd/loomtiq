import { z } from 'zod';
import { AuthError, AuthErrorCode } from './errors';

/** Scopes IAM issues for the loomtiq-web public client. */
export const OIDC_SCOPE = 'openid offline_access';

export interface OidcEndpoints {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  endSessionEndpoint: string;
  jwksUri: string;
}

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  audience: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  idToken: string | null;
  expiresIn: number;
}

const httpUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}, 'must be an absolute http(s) URL');

const discoverySchema = z.object({
  issuer: httpUrl,
  authorization_endpoint: httpUrl,
  token_endpoint: httpUrl,
  end_session_endpoint: httpUrl,
  jwks_uri: httpUrl,
});

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  id_token: z.string().min(1).optional(),
  expires_in: z.number().positive(),
  token_type: z.string().min(1),
});

export function issuerFromBaseUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/api/auth`;
}

export function authorizeUrl(endpoints: OidcEndpoints, request: AuthorizeRequest): string {
  const url = new URL(endpoints.authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', request.clientId);
  url.searchParams.set('redirect_uri', request.redirectUri);
  url.searchParams.set('scope', OIDC_SCOPE);
  url.searchParams.set('code_challenge', request.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', request.state);
  url.searchParams.set('nonce', request.nonce);
  url.searchParams.set('resource', request.audience);
  // IAM keeps its own session for days. Without this, a locked or expired product session could be
  // replaced by a new one with no password, because IAM would issue a code at once.
  url.searchParams.set('prompt', 'login');
  return url.href;
}

export function endSessionUrl(
  endpoints: OidcEndpoints,
  input: { clientId: string; postLogoutRedirectUri: string; idToken: string },
): string {
  const url = new URL(endpoints.endSessionEndpoint);
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('post_logout_redirect_uri', input.postLogoutRedirectUri);
  url.searchParams.set('id_token_hint', input.idToken);
  return url.href;
}

export function authorizationCodeBody(input: {
  clientId: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  audience: string;
}): URLSearchParams {
  const body = new URLSearchParams();
  body.set('grant_type', 'authorization_code');
  body.set('client_id', input.clientId);
  body.set('redirect_uri', input.redirectUri);
  body.set('code', input.code);
  body.set('code_verifier', input.codeVerifier);
  body.set('resource', input.audience);
  return body;
}

export function refreshTokenBody(input: {
  clientId: string;
  refreshToken: string;
  audience: string;
}): URLSearchParams {
  const body = new URLSearchParams();
  body.set('grant_type', 'refresh_token');
  body.set('client_id', input.clientId);
  body.set('refresh_token', input.refreshToken);
  body.set('resource', input.audience);
  return body;
}

export async function discoverOidc(
  issuer: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OidcEndpoints> {
  const expected = issuer.replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetchImpl(`${expected}/.well-known/openid-configuration`, {
      headers: { accept: 'application/json' },
    });
  } catch {
    throw new AuthError(
      AuthErrorCode.providerFailed,
      'The identity provider could not be reached.',
    );
  }
  if (!response.ok) {
    throw new AuthError(
      AuthErrorCode.providerFailed,
      'The identity provider could not be reached.',
    );
  }
  const parsed = discoverySchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new AuthError(
      AuthErrorCode.providerFailed,
      'The identity provider discovery document is invalid.',
    );
  }
  if (parsed.data.issuer.replace(/\/+$/, '') !== expected) {
    throw new AuthError(
      AuthErrorCode.providerFailed,
      'The identity provider issuer does not match the configured issuer.',
    );
  }
  return {
    issuer: parsed.data.issuer.replace(/\/+$/, ''),
    authorizationEndpoint: parsed.data.authorization_endpoint,
    tokenEndpoint: parsed.data.token_endpoint,
    endSessionEndpoint: parsed.data.end_session_endpoint,
    jwksUri: parsed.data.jwks_uri,
  };
}

export async function requestToken(
  tokenEndpoint: string,
  body: URLSearchParams,
  fetchImpl: typeof fetch = fetch,
): Promise<TokenSet> {
  let response: Response;
  try {
    response = await fetchImpl(tokenEndpoint, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
    });
  } catch {
    throw new AuthError(
      AuthErrorCode.providerFailed,
      'The identity provider could not be reached.',
    );
  }
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = typeof json === 'object' && json && 'error' in json ? String(json.error) : '';
    if (error === 'invalid_grant') {
      throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
    }
    throw new AuthError(
      AuthErrorCode.providerFailed,
      'The identity provider rejected the token request.',
    );
  }
  const parsed = tokenSchema.safeParse(json);
  if (!parsed.success) {
    throw new AuthError(
      AuthErrorCode.providerFailed,
      'The identity provider token response is invalid.',
    );
  }
  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token,
    idToken: parsed.data.id_token ?? null,
    expiresIn: parsed.data.expires_in,
  };
}
