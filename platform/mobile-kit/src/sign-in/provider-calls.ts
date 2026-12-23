import { z } from 'zod';
import { READ_TIMEOUT_MS } from '../api/field-api';
import { withTimeLimit } from '../time-limit';
import { SignInError, SignInErrorCode } from './sign-in-error';
import { throttledErrorOf } from './throttled';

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
  revocation_endpoint: httpUrl,
});

export interface OidcEndpoints {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint: string;
}

export async function discover(issuer: string, fetchImpl: typeof fetch): Promise<OidcEndpoints> {
  const expected = issuer.replace(/\/+$/, '');
  const document = await withTimeLimit(
    READ_TIMEOUT_MS,
    (signal) => fetchDiscoveryDocument(expected, fetchImpl, signal),
    providerUnreachable,
  );
  const parsed = discoverySchema.safeParse(document);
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

async function fetchDiscoveryDocument(
  expectedIssuer: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(`${expectedIssuer}/.well-known/openid-configuration`, {
      headers: { accept: 'application/json' },
      signal,
    });
  } catch {
    throw providerUnreachable();
  }
  if (!response.ok) {
    throw providerUnreachable();
  }
  return response.json();
}

export function providerUnreachable(): SignInError {
  return new SignInError(
    SignInErrorCode.providerFailed,
    'The identity provider could not be reached.',
  );
}

interface FormAnswer {
  ok: boolean;
  json: unknown;
  /** Set when the answer was a 429. */
  throttled: SignInError | undefined;
}

export async function postForm(input: {
  fetchImpl: typeof fetch;
  url: string;
  body: URLSearchParams;
  timeoutMs: number;
}): Promise<FormAnswer> {
  // The limit covers reading the body too: a server can answer the headers and then stall.
  return withTimeLimit(input.timeoutMs, (signal) => sendForm(input, signal), providerUnreachable);
}

async function sendForm(
  input: { fetchImpl: typeof fetch; url: string; body: URLSearchParams },
  signal: AbortSignal,
): Promise<FormAnswer> {
  let response: Response;
  try {
    response = await input.fetchImpl(input.url, {
      method: 'POST',
      signal,
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      // A string body: React Native's fetch types do not accept URLSearchParams, and older
      // React Native versions sent it wrongly. The content type above is set explicitly.
      body: input.body.toString(),
    });
  } catch {
    throw providerUnreachable();
  }
  const json: unknown = await response.json().catch(() => null);
  return { ok: response.ok, json, throttled: throttledErrorOf(response) };
}
