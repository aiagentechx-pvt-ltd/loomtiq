import { z } from 'zod';
import { READ_TIMEOUT_MS } from '../api/field-api';
import { withTimeLimit } from '../time-limit';
import { authorizationUrl } from './authorization-request';
import type { AuthorizationRequestSettings } from './authorization-request';
import { discover, providerUnreachable } from './provider-calls';
import type { AuthorizationSecrets, AuthorizationSecretsSource } from './ports';
import { SignInError, SignInErrorCode } from './sign-in-error';
import { throttledErrorOf } from './throttled';

const REDIRECT_STATUS_MIN = 300;
const REDIRECT_STATUS_MAX = 399;

const answerBodySchema = z.object({ url: z.string().min(1) });

export interface StartFloorAuthorizationInput {
  issuer: string;
  settings: AuthorizationRequestSettings;
  secrets: AuthorizationSecretsSource;
  fetchImpl?: typeof fetch;
}

export interface FloorAuthorization {
  /** The signed authorisation query the floor sign-in endpoint takes as `oauth_query`. */
  signedQuery: string;
  /** The state as the identity provider returned it. */
  state: string;
  /** Kept on the device for the code exchange; never logged or sent to the floor endpoint. */
  secrets: AuthorizationSecrets;
}

/**
 * Starts the authorisation code request with a plain HTTP call, not a browser (ADR-0023 A1.1).
 * The caller sends `signedQuery` and `state` to the floor sign-in endpoint, then exchanges the
 * code with `secrets.codeVerifier`.
 */
export async function startFloorAuthorization(
  input: StartFloorAuthorizationInput,
): Promise<FloorAuthorization> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const endpoints = await discover(input.issuer, fetchImpl);
  const secrets = await input.secrets.createSecrets();
  const requestUrl = authorizationUrl(endpoints.authorizationEndpoint, input.settings, secrets);
  const answerUrl = await withTimeLimit(
    READ_TIMEOUT_MS,
    (signal) => requestAnswerUrl(requestUrl, fetchImpl, signal),
    providerUnreachable,
  );
  return {
    ...signedRequestFrom(answerUrl, endpoints.authorizationEndpoint, secrets.state),
    secrets,
  };
}

async function requestAnswerUrl(
  requestUrl: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<string> {
  let response: Response;
  try {
    // IAM answers 200 JSON with the sign-in url, or a redirect to it. A fetch that follows the
    // redirect anyway lands on the sign-in page's HTML, which is refused as a bad answer.
    response = await fetchImpl(requestUrl, {
      redirect: 'manual',
      // A session cookie from an earlier sign-in would trip the identity provider's origin check.
      credentials: 'omit',
      headers: { accept: 'application/json' },
      signal,
    });
  } catch {
    throw providerUnreachable();
  }
  const throttled = throttledErrorOf(response);
  if (throttled) {
    throw throttled;
  }
  const location = response.headers.get('location');
  if (isRedirect(response.status) && location) {
    return location;
  }
  if (!response.ok) {
    throw badAnswer();
  }
  const body = answerBodySchema.safeParse(await response.json().catch(() => null));
  if (!body.success) {
    throw badAnswer();
  }
  return body.data.url;
}

function signedRequestFrom(
  answer: string,
  authorizationEndpoint: string,
  expectedState: string,
): { signedQuery: string; state: string } {
  const answerUrl = resolveAnswer(answer, authorizationEndpoint);
  const { search, searchParams } = answerUrl;
  const state = searchParams.get('state');
  if (!searchParams.get('sig') || !state) {
    throw badAnswer();
  }
  if (state !== expectedState) {
    throw new SignInError(
      SignInErrorCode.stateMismatch,
      'The authorization answer state does not match.',
    );
  }
  // The query is returned exactly as the provider wrote it: the signature covers its bytes.
  return { signedQuery: search.slice(1), state };
}

/** IAM's url is relative; it must stay on the authorize endpoint's origin. */
function resolveAnswer(answer: string, authorizationEndpoint: string): URL {
  let resolved: URL;
  try {
    resolved = new URL(answer, authorizationEndpoint);
  } catch {
    throw badAnswer();
  }
  if (resolved.origin !== new URL(authorizationEndpoint).origin) {
    throw badAnswer();
  }
  return resolved;
}

function isRedirect(status: number): boolean {
  return status >= REDIRECT_STATUS_MIN && status <= REDIRECT_STATUS_MAX;
}

function badAnswer(): SignInError {
  return new SignInError(
    SignInErrorCode.providerFailed,
    'The identity provider did not answer the authorization request with a signed request.',
  );
}
