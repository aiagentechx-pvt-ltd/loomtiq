import { z } from 'zod';
import type {
  AuthorizationBrowser,
  AuthorizationRedirect,
  AuthorizationSecrets,
  StoredSession,
  TokenVault,
} from './ports';
import { clearIfRefreshHeld, createSessionLock, writeIfRefreshHeld } from './session-lock';
import type { SessionLock } from './session-lock';
import { SignInError, SignInErrorCode } from './sign-in-error';

export { SignInError };

/** Refresh the access token when it expires within this many milliseconds. */
export const ACCESS_TOKEN_REFRESH_LEAD_MS = 120_000;

const OIDC_SCOPE = 'openid offline_access';
const CODE_CHALLENGE_METHOD = 'S256';
/** A shared device must not reuse the previous person's identity-provider cookie. */
const PROMPT_LOGIN = 'login';

const httpUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}, 'must be an absolute http(s) URL');

const settingsSchema = z.object({
  issuer: httpUrl,
  clientId: z.string().min(1),
  redirectUri: z.string().min(1),
  audience: z.string().min(1),
});

const discoverySchema = z.object({
  issuer: httpUrl,
  authorization_endpoint: httpUrl,
  token_endpoint: httpUrl,
  revocation_endpoint: httpUrl,
});

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  id_token: z.string().min(1).optional(),
  expires_in: z.number().positive(),
  token_type: z.string().min(1),
});

export interface SignInSettings {
  issuer: string;
  clientId: string;
  redirectUri: string;
  audience: string;
}

export interface SignOutResult {
  signedOut: true;
  /** The provider did not revoke the refresh token. The vault is still clear. */
  revokeFailed: boolean;
}

export interface SignInSession {
  /** Exchanges the authorization code. Tokens are written only to the vault. */
  signIn(): Promise<void>;
  /** Access token for the next request. Refreshes when the token is inside the lead time. */
  accessToken(): Promise<string>;
  signOut(): Promise<SignOutResult>;
}

export interface CreateSignInSessionInput {
  settings: SignInSettings;
  vault: TokenVault;
  browser: AuthorizationBrowser;
  now?: () => Date;
  fetchImpl?: typeof fetch;
}

interface SessionDeps {
  settings: SignInSettings;
  vault: TokenVault;
  browser: AuthorizationBrowser;
  fetchImpl: typeof fetch;
  now: () => Date;
  gate: SessionLock;
}

type AccessDecision =
  { kind: 'ready'; accessToken: string } | { kind: 'refresh'; refresh: Promise<string> };

interface OidcEndpoints {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint: string;
}

interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

type TokenPurpose = 'exchange' | 'refresh';

export function createSignInSession(input: CreateSignInSessionInput): SignInSession {
  const gate = createSessionLock();
  const deps: SessionDeps = {
    settings: parseSettings(input.settings),
    vault: input.vault,
    browser: input.browser,
    fetchImpl: input.fetchImpl ?? fetch,
    now: input.now ?? defaultNow,
    gate,
  };
  return {
    signIn: () => gate.enqueue(() => signIn(deps)),
    accessToken: () => accessTokenForRequest(deps),
    signOut: () => gate.enqueue(() => signOut(deps)),
  };
}

async function signIn(deps: SessionDeps): Promise<void> {
  const endpoints = await discover(deps.settings.issuer, deps.fetchImpl);
  const secrets = await deps.browser.createSecrets();
  const redirect = await openAuthorization(deps, endpoints.authorizationEndpoint, secrets);
  if (redirect.state !== secrets.state) {
    throw new SignInError(
      SignInErrorCode.stateMismatch,
      'The authorization redirect state does not match.',
    );
  }
  const tokens = await requestTokens({
    fetchImpl: deps.fetchImpl,
    tokenEndpoint: endpoints.tokenEndpoint,
    body: authorizationCodeBody(deps.settings, redirect.code, secrets.codeVerifier),
    purpose: 'exchange',
  });
  await deps.vault.write(storedFrom(tokens, deps.now()));
}

async function accessTokenForRequest(deps: SessionDeps): Promise<string> {
  const decision = await deps.gate.enqueue(() => startAccess(deps));
  if (decision.kind === 'ready') {
    return decision.accessToken;
  }
  return decision.refresh;
}

async function startAccess(deps: SessionDeps): Promise<AccessDecision> {
  const stored = await deps.vault.read();
  if (!stored) {
    throw new SignInError(SignInErrorCode.signedOut, 'signed out');
  }
  if (!accessTokenNeedsRefresh(stored.accessExpiresAt, deps.now())) {
    return { kind: 'ready', accessToken: stored.accessToken };
  }
  // The token request stays outside the queue so sign-out can clear the vault before the write.
  return {
    kind: 'refresh',
    refresh: deps.gate.shareRefresh(() => refreshStored(deps, stored.refreshToken)),
  };
}

async function refreshStored(deps: SessionDeps, refreshToken: string): Promise<string> {
  try {
    const endpoints = await discover(deps.settings.issuer, deps.fetchImpl);
    const tokens = await requestTokens({
      fetchImpl: deps.fetchImpl,
      tokenEndpoint: endpoints.tokenEndpoint,
      body: refreshTokenBody(deps.settings, refreshToken),
      purpose: 'refresh',
    });
    const stored = storedFrom(tokens, deps.now());
    return await deps.gate.enqueue(() => writeIfRefreshHeld(deps.vault, refreshToken, stored));
  } catch (error) {
    if (error instanceof SignInError && error.code === SignInErrorCode.signedOut) {
      await deps.gate.enqueue(() => clearIfRefreshHeld(deps.vault, refreshToken));
    }
    throw error;
  }
}

async function openAuthorization(
  deps: SessionDeps,
  authorizationEndpoint: string,
  secrets: AuthorizationSecrets,
): Promise<AuthorizationRedirect> {
  try {
    return await deps.browser.open(
      authorizationUrl(authorizationEndpoint, deps.settings, secrets),
      deps.settings.redirectUri,
    );
  } catch (error) {
    throw browserSignInError(error);
  }
}

function browserSignInError(error: unknown): SignInError {
  if (error instanceof SignInError) {
    return error;
  }
  if (error instanceof Error && error.message.length > 0) {
    return new SignInError(SignInErrorCode.browserClosed, error.message);
  }
  return new SignInError(
    SignInErrorCode.browserClosed,
    'The sign-in browser was closed before it redirected.',
  );
}

async function signOut(deps: SessionDeps): Promise<SignOutResult> {
  const stored = await deps.vault.read();
  const revokeFailed = stored ? await refreshRevokeFailed(deps, stored.refreshToken) : false;
  // The device must not keep a token after sign-out, including when the provider did not revoke it.
  if (stored) {
    await clearIfRefreshHeld(deps.vault, stored.refreshToken);
  } else {
    await deps.vault.clear();
  }
  return { signedOut: true, revokeFailed };
}

async function refreshRevokeFailed(deps: SessionDeps, refreshToken: string): Promise<boolean> {
  try {
    await revokeRefreshToken(deps, refreshToken);
    return false;
  } catch {
    return true;
  }
}

async function revokeRefreshToken(deps: SessionDeps, refreshToken: string): Promise<void> {
  const endpoints = await discover(deps.settings.issuer, deps.fetchImpl);
  const response = await postForm(
    deps.fetchImpl,
    endpoints.revocationEndpoint,
    revokeBody(deps.settings.clientId, refreshToken),
  );
  if (!response.ok) {
    throw new SignInError(SignInErrorCode.revokeFailed, 'The refresh token could not be revoked.');
  }
}

function authorizationUrl(
  authorizationEndpoint: string,
  settings: SignInSettings,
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

function authorizationCodeBody(
  settings: SignInSettings,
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

function refreshTokenBody(settings: SignInSettings, refreshToken: string): URLSearchParams {
  const body = new URLSearchParams();
  body.set('grant_type', 'refresh_token');
  body.set('client_id', settings.clientId);
  body.set('refresh_token', refreshToken);
  body.set('resource', settings.audience);
  return body;
}

function revokeBody(clientId: string, refreshToken: string): URLSearchParams {
  const body = new URLSearchParams();
  body.set('token', refreshToken);
  body.set('token_type_hint', 'refresh_token');
  body.set('client_id', clientId);
  return body;
}

function storedFrom(tokens: TokenResponse, now: Date): StoredSession {
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    accessExpiresAt: new Date(now.getTime() + tokens.expiresIn * 1000).toISOString(),
  };
}

function accessTokenNeedsRefresh(accessExpiresAt: string, now: Date): boolean {
  const expiresAtMs = Date.parse(accessExpiresAt);
  if (Number.isNaN(expiresAtMs)) {
    return true;
  }
  return expiresAtMs - now.getTime() <= ACCESS_TOKEN_REFRESH_LEAD_MS;
}

function parseSettings(settings: SignInSettings): SignInSettings {
  const parsed = settingsSchema.safeParse(settings);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue ? issue.path.join('.') : 'settings';
    throw new SignInError(
      SignInErrorCode.invalidSettings,
      `Sign-in settings field ${field} is invalid.`,
    );
  }
  return parsed.data;
}

async function discover(issuer: string, fetchImpl: typeof fetch): Promise<OidcEndpoints> {
  const expected = issuer.replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetchImpl(`${expected}/.well-known/openid-configuration`, {
      headers: { accept: 'application/json' },
    });
  } catch {
    throw new SignInError(
      SignInErrorCode.providerFailed,
      'The identity provider could not be reached.',
    );
  }
  if (!response.ok) {
    throw new SignInError(
      SignInErrorCode.providerFailed,
      'The identity provider could not be reached.',
    );
  }
  const parsed = discoverySchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new SignInError(
      SignInErrorCode.providerFailed,
      'The identity provider discovery document is invalid.',
    );
  }
  if (parsed.data.issuer.replace(/\/+$/, '') !== expected) {
    throw new SignInError(
      SignInErrorCode.providerFailed,
      'The identity provider issuer does not match the configured issuer.',
    );
  }
  return {
    authorizationEndpoint: parsed.data.authorization_endpoint,
    tokenEndpoint: parsed.data.token_endpoint,
    revocationEndpoint: parsed.data.revocation_endpoint,
  };
}

async function requestTokens(input: {
  fetchImpl: typeof fetch;
  tokenEndpoint: string;
  body: URLSearchParams;
  purpose: TokenPurpose;
}): Promise<TokenResponse> {
  const body = await postForm(input.fetchImpl, input.tokenEndpoint, input.body);
  if (!body.ok) {
    refuseToken(body.json, input.purpose);
  }
  return parseTokenResponse(body.json);
}

function refuseToken(json: unknown, purpose: TokenPurpose): never {
  if (purpose === 'refresh' && errorCode(json) === 'invalid_grant') {
    throw new SignInError(SignInErrorCode.signedOut, 'signed out');
  }
  throw new SignInError(
    SignInErrorCode.providerFailed,
    'The identity provider rejected the token request.',
  );
}

function parseTokenResponse(json: unknown): TokenResponse {
  const parsed = tokenSchema.safeParse(json);
  if (!parsed.success) {
    throw new SignInError(
      SignInErrorCode.providerFailed,
      'The identity provider token response is invalid.',
    );
  }
  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token,
    expiresIn: parsed.data.expires_in,
  };
}

async function postForm(
  fetchImpl: typeof fetch,
  url: string,
  body: URLSearchParams,
): Promise<{ ok: boolean; json: unknown }> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      // A string body: React Native's fetch types do not accept URLSearchParams, and older
      // React Native versions sent it wrongly. The content type above is set explicitly.
      body: body.toString(),
    });
  } catch {
    throw new SignInError(
      SignInErrorCode.providerFailed,
      'The identity provider could not be reached.',
    );
  }
  const json: unknown = await response.json().catch(() => null);
  return { ok: response.ok, json };
}

function errorCode(json: unknown): string {
  if (typeof json !== 'object' || json === null || !('error' in json)) {
    return '';
  }
  const error = json.error;
  return typeof error === 'string' ? error : '';
}

function defaultNow(): Date {
  return new Date();
}
