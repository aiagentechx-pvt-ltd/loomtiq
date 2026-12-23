import { z } from 'zod';
import { READ_TIMEOUT_MS } from '../api/field-api';
import { authorizationUrl } from './authorization-request';
import { postFloorActivity } from './floor-activity';
import { startFloorAuthorization } from './floor-authorization';
import type { FloorAuthorization } from './floor-authorization';
import { pinResultUnknown, postFloorSetPin } from './floor-set-pin';
import { postFloorSignIn } from './floor-sign-in';
import type { FloorPerson, FloorRedirect } from './floor-sign-in';
import { issuerUrl } from './issuer-url';
import { discover, postForm } from './provider-calls';
import type {
  AuthorizationBrowser,
  AuthorizationRedirect,
  AuthorizationSecrets,
  StoredSession,
  TokenVault,
} from './ports';
import { authorizationCodeBody, refreshTokenBody, revokeBody } from './token-request-bodies';
import { clearIfRefreshHeld, createSessionLock, writeIfRefreshHeld } from './session-lock';
import type { SessionLock } from './session-lock';
import { SignInError, SignInErrorCode } from './sign-in-error';

export { SignInError };

/** Refresh the access token when it expires within this many milliseconds. */
export const ACCESS_TOKEN_REFRESH_LEAD_MS = 120_000;

/**
 * A token request waits longer than a read. When a refresh is cut off after the server rotated the
 * refresh token, the server repeats its answer to the old token for 60 seconds. This limit stays
 * well below that, so the next try can still use it; after it the old token signs the person out.
 */
export const REFRESH_TIMEOUT_MS = 30_000;

const settingsSchema = z.object({
  issuer: issuerUrl,
  clientId: z.string().min(1),
  redirectUri: z.string().min(1),
  audience: z.string().min(1),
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

export interface DeviceSignInInput {
  /** The secret of the enrolled device (ADR-0023 A1.3). */
  deviceCredential: string;
  person: FloorPerson;
  pin: string;
}

/** A temporary PIN gives a ticket for setting the PIN; the caller shows that step. No tokens exist yet. */
export type DeviceSignInResult =
  { kind: 'signed-in' } | { kind: 'must-change-pin'; changeTicket: string };

export interface SetPinInput {
  /** The secret of the enrolled device (ADR-0023 A1.3). */
  deviceCredential: string;
  /** From the `must-change-pin` answer. `setPinOnDevice` says when it can be used again. */
  changeTicket: string;
  newPin: string;
}

export interface SignInSession {
  /** Exchanges the authorization code. Tokens are written only to the vault. */
  signIn(): Promise<void>;
  /**
   * Signs in at an enrolled floor device with no browser (ADR-0023 A1). Every call starts a new
   * authorisation request. Tokens are written only to the vault.
   */
  signInOnDevice(input: DeviceSignInInput): Promise<DeviceSignInResult>;
  /**
   * Sets the person's own PIN after a temporary one and signs them in. After `pin-result-unknown`
   * the PIN may be set. After any other error it is not, and the ticket can be used again, but
   * after `pin-change-refused` it may no longer be good.
   */
  setPinOnDevice(input: SetPinInput): Promise<void>;
  /** Access token for the next request. Refreshes when the token is inside the lead time. */
  accessToken(): Promise<string>;
  /**
   * Tells the sign-in service when the person at an enrolled device last did something, so that its
   * idle time starts again. A failure ends no session: report again later.
   */
  reportActivity(activeAt: Date): Promise<void>;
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
    signInOnDevice: (floorInput) => gate.enqueue(() => signInOnDevice(deps, floorInput)),
    setPinOnDevice: (pinInput) => gate.enqueue(() => setPinOnDevice(deps, pinInput)),
    accessToken: () => accessTokenForRequest(deps),
    reportActivity: (activeAt) => reportActivity(deps, activeAt),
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

async function signInOnDevice(
  deps: SessionDeps,
  input: DeviceSignInInput,
): Promise<DeviceSignInResult> {
  const started = await startDeviceAuthorization(deps);
  const answer = await postFloorSignIn({
    url: floorSignInUrl(deps.settings),
    redirectUri: deps.settings.redirectUri,
    deviceCredential: input.deviceCredential,
    person: input.person,
    pin: input.pin,
    signedQuery: started.signedQuery,
    fetchImpl: deps.fetchImpl,
  });
  if (answer.kind === 'must-change-pin') {
    return answer;
  }
  await finishDeviceSignIn(deps, started, answer);
  return { kind: 'signed-in' };
}

async function setPinOnDevice(deps: SessionDeps, input: SetPinInput): Promise<void> {
  const started = await startDeviceAuthorization(deps);
  const redirect = await postFloorSetPin({
    url: `${floorSignInUrl(deps.settings)}/set-pin`,
    redirectUri: deps.settings.redirectUri,
    deviceCredential: input.deviceCredential,
    changeTicket: input.changeTicket,
    newPin: input.newPin,
    signedQuery: started.signedQuery,
    fetchImpl: deps.fetchImpl,
  });
  try {
    await finishDeviceSignIn(deps, started, redirect);
  } catch {
    // The PIN is set by now: the caller must not ask for another one.
    throw pinResultUnknown();
  }
}

function floorSignInUrl(settings: SignInSettings): string {
  return `${issuerBase(settings)}/sign-in/floor`;
}

function issuerBase(settings: SignInSettings): string {
  return settings.issuer.replace(/\/+$/, '');
}

function startDeviceAuthorization(deps: SessionDeps): Promise<FloorAuthorization> {
  return startFloorAuthorization({
    issuer: deps.settings.issuer,
    settings: deps.settings,
    secrets: deps.browser,
    fetchImpl: deps.fetchImpl,
  });
}

/** Exchanges the code of a floor answer and writes the tokens. */
async function finishDeviceSignIn(
  deps: SessionDeps,
  started: FloorAuthorization,
  redirect: FloorRedirect,
): Promise<void> {
  if (redirect.state !== started.state) {
    throw new SignInError(
      SignInErrorCode.stateMismatch,
      'The sign-in redirect state does not match.',
    );
  }
  const endpoints = await discover(deps.settings.issuer, deps.fetchImpl);
  const tokens = await requestTokens({
    fetchImpl: deps.fetchImpl,
    tokenEndpoint: endpoints.tokenEndpoint,
    body: authorizationCodeBody(deps.settings, redirect.code, started.secrets.codeVerifier),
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

/** The request itself stays outside the queue, so a slow report holds nothing up. */
async function reportActivity(deps: SessionDeps, activeAt: Date): Promise<void> {
  const { refreshToken } = await deps.gate.enqueue(() => storedSession(deps));
  await postFloorActivity({
    url: `${issuerBase(deps.settings)}/floor/activity`,
    refreshToken,
    activeAt,
    now: deps.now(),
    fetchImpl: deps.fetchImpl,
  });
}

async function storedSession(deps: SessionDeps): Promise<StoredSession> {
  const stored = await deps.vault.read();
  if (!stored) {
    throw new SignInError(SignInErrorCode.signedOut, 'signed out');
  }
  return stored;
}

async function startAccess(deps: SessionDeps): Promise<AccessDecision> {
  const stored = await storedSession(deps);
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
  const response = await postForm({
    fetchImpl: deps.fetchImpl,
    url: endpoints.revocationEndpoint,
    body: revokeBody(deps.settings.clientId, refreshToken),
    timeoutMs: READ_TIMEOUT_MS,
  });
  if (!response.ok) {
    throw new SignInError(SignInErrorCode.revokeFailed, 'The refresh token could not be revoked.');
  }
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

async function requestTokens(input: {
  fetchImpl: typeof fetch;
  tokenEndpoint: string;
  body: URLSearchParams;
  purpose: TokenPurpose;
}): Promise<TokenResponse> {
  const body = await postForm({
    fetchImpl: input.fetchImpl,
    url: input.tokenEndpoint,
    body: input.body,
    timeoutMs: REFRESH_TIMEOUT_MS,
  });
  // Only a sign-in: a refresh that must wait fails like any other one, and the next request tries again.
  if (body.throttled && input.purpose === 'exchange') {
    throw body.throttled;
  }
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
