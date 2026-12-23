import { z } from 'zod';
import { COMMAND_TIMEOUT_MS } from '../api/field-api';
import { withTimeLimit } from '../time-limit';
import { providerUnreachable } from './provider-calls';
import { SignInError, SignInErrorCode } from './sign-in-error';

const STATUS_UNAUTHORIZED = 401;
const STATUS_FORBIDDEN = 403;
const STATUS_TOO_MANY_REQUESTS = 429;
const STATUS_UNAVAILABLE = 503;
/** The code IAM puts in the body of the 403 for a login that is not active. */
const ACCESS_NOT_ACTIVE_CODE = 'ACCESS_NOT_ACTIVE';
const REDIRECT_STATUS_MIN = 300;
const REDIRECT_STATUS_MAX = 399;

/** Exactly one way to name the person, as the floor endpoint takes it (ADR-0023 A1.2). */
export type FloorPerson = { badgeToken: string } | { employeeCode: string } | { userId: string };

export interface PostFloorSignInInput {
  /** The sign-in url of the identity provider: `<issuer>/sign-in/floor`. */
  url: string;
  /** The custom-scheme redirect the native client registered. */
  redirectUri: string;
  deviceCredential: string;
  person: FloorPerson;
  pin: string;
  /** The signed query of the authorisation request this sign-in finishes. */
  signedQuery: string;
  fetchImpl: typeof fetch;
}

/** The code of a good answer, and the state of the request it belongs to. */
export interface FloorRedirect {
  code: string;
  state: string;
}

/** What the floor endpoint answered, before any token is asked for. */
export type FloorAnswer =
  ({ kind: 'redirect' } & FloorRedirect) | { kind: 'must-change-pin'; changeTicket: string };

const errorBodySchema = z.object({ code: z.string() });
const redirectBodySchema = z.object({ url: z.string().min(1) });
const changeTicketBodySchema = z.object({
  mustChangePin: z.literal(true),
  changeTicket: z.string().min(1),
});

/**
 * Posts the floor sign-in. The answer is the redirect with the code (a `Location` header or the
 * JSON `url`), or a ticket for setting the PIN. No message or error here carries the PIN, the
 * badge token, the device credential or the code.
 */
export async function postFloorSignIn(input: PostFloorSignInInput): Promise<FloorAnswer> {
  const response = await postToFloor({
    url: input.url,
    fetchImpl: input.fetchImpl,
    body: {
      deviceCredential: input.deviceCredential,
      ...input.person,
      pin: input.pin,
      oauth_query: input.signedQuery,
    },
  });
  refuseStatus(response);
  const ticket = changeTicketBodySchema.safeParse(response.json);
  if (response.ok && ticket.success) {
    return { kind: 'must-change-pin', changeTicket: ticket.data.changeTicket };
  }
  return { kind: 'redirect', ...redirectOf(response, input.redirectUri) };
}

interface PostToFloorInput {
  url: string;
  body: Record<string, string>;
  fetchImpl: typeof fetch;
}

export interface FloorResponse {
  status: number;
  ok: boolean;
  location: string | null;
  /** The wait a 429 asks for, when it names one. */
  retryAfterSeconds: number | undefined;
  json: unknown;
}

/** Sends one floor sign-in request. No answer in time, or no network, is a `provider-failed` error. */
export function postToFloor(input: PostToFloorInput): Promise<FloorResponse> {
  // The limit covers reading the body too: a server can answer the headers and then stall.
  return withTimeLimit(
    COMMAND_TIMEOUT_MS,
    (signal) => sendAndRead(input, signal),
    providerUnreachable,
  );
}

/** The code and state of a good answer: a `Location` header or the JSON `url`. */
export function redirectOf(response: FloorResponse, redirectUri: string): FloorRedirect {
  if (isRedirect(response.status) && response.location) {
    return parseRedirect(response.location, redirectUri);
  }
  const redirect = redirectBodySchema.safeParse(response.json);
  if (!response.ok || !redirect.success) {
    throw badAnswer();
  }
  return parseRedirect(redirect.data.url, redirectUri);
}

async function sendAndRead(input: PostToFloorInput, signal: AbortSignal): Promise<FloorResponse> {
  let response: Response;
  try {
    // Never followed: the redirect goes to a custom scheme that no fetch can open.
    response = await input.fetchImpl(input.url, {
      method: 'POST',
      redirect: 'manual',
      // A session cookie from an earlier sign-in would trip the identity provider's origin check.
      credentials: 'omit',
      signal,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(input.body),
    });
  } catch {
    throw providerUnreachable();
  }
  const json: unknown = await response.json().catch(() => null);
  return {
    status: response.status,
    ok: response.ok,
    location: response.headers.get('location'),
    retryAfterSeconds: retryAfterSecondsOf(response.headers),
    json,
  };
}

/** The sign-in service's own limiter answers `Retry-After`; the library under it, `X-Retry-After`. */
function retryAfterSecondsOf(headers: Headers): number | undefined {
  const seconds = Number(headers.get('retry-after') ?? headers.get('x-retry-after'));
  return Number.isInteger(seconds) && seconds > 0 ? seconds : undefined;
}

export function throttledError({ retryAfterSeconds }: FloorResponse): SignInError {
  return new SignInError(
    SignInErrorCode.throttled,
    'Too many sign-in attempts. Try again later.',
    retryAfterSeconds,
  );
}

function refuseStatus(response: FloorResponse): void {
  const { status, json } = response;
  if (status === STATUS_UNAUTHORIZED) {
    throw new SignInError(
      SignInErrorCode.invalidLogin,
      'The badge, employee code or PIN is not valid.',
    );
  }
  if (status === STATUS_FORBIDDEN && errorCodeOf(json) === ACCESS_NOT_ACTIVE_CODE) {
    throw new SignInError(SignInErrorCode.accessNotActive, 'This access is not active.');
  }
  if (status === STATUS_TOO_MANY_REQUESTS) {
    throw throttledError(response);
  }
  if (status === STATUS_UNAVAILABLE) {
    throw new SignInError(
      SignInErrorCode.serverBusy,
      'The service is busy. Try again in a moment.',
    );
  }
}

/** The code and state of the redirect, read without a URL parser: custom schemes parse unevenly. */
function parseRedirect(redirect: string, redirectUri: string): FloorRedirect {
  const [beforeFragment = ''] = redirect.split('#');
  const queryStart = beforeFragment.indexOf('?');
  const target = queryStart < 0 ? beforeFragment : beforeFragment.slice(0, queryStart);
  if (queryStart < 0 || target !== redirectUri) {
    throw badAnswer();
  }
  const params = new URLSearchParams(beforeFragment.slice(queryStart + 1));
  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state) {
    throw badAnswer();
  }
  return { code, state };
}

/** The `code` of an error body of IAM, or empty text when it has none. */
export function errorCodeOf(json: unknown): string {
  const body = errorBodySchema.safeParse(json);
  return body.success ? body.data.code : '';
}

function isRedirect(status: number): boolean {
  return status >= REDIRECT_STATUS_MIN && status <= REDIRECT_STATUS_MAX;
}

function badAnswer(): SignInError {
  return new SignInError(
    SignInErrorCode.providerFailed,
    'The identity provider did not answer the sign-in with a code.',
  );
}
