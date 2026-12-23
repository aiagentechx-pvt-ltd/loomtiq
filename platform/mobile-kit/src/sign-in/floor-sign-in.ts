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

/** What the floor endpoint answered, before any token is asked for. */
export type FloorAnswer =
  | { kind: 'redirect'; code: string; state: string }
  | { kind: 'must-change-pin'; changeTicket: string };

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
  // The limit covers reading the body too: a server can answer the headers and then stall.
  const response = await withTimeLimit(
    COMMAND_TIMEOUT_MS,
    (signal) => sendAndRead(input, signal),
    providerUnreachable,
  );
  refuseStatus(response);
  if (isRedirect(response.status) && response.location) {
    return redirectAnswer(response.location, input.redirectUri);
  }
  if (!response.ok) {
    throw badAnswer();
  }
  const ticket = changeTicketBodySchema.safeParse(response.json);
  if (ticket.success) {
    return { kind: 'must-change-pin', changeTicket: ticket.data.changeTicket };
  }
  const redirect = redirectBodySchema.safeParse(response.json);
  if (!redirect.success) {
    throw badAnswer();
  }
  return redirectAnswer(redirect.data.url, input.redirectUri);
}

interface FloorResponse {
  status: number;
  ok: boolean;
  location: string | null;
  json: unknown;
}

async function sendAndRead(
  input: PostFloorSignInInput,
  signal: AbortSignal,
): Promise<FloorResponse> {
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
      body: JSON.stringify({
        deviceCredential: input.deviceCredential,
        ...input.person,
        pin: input.pin,
        oauth_query: input.signedQuery,
      }),
    });
  } catch {
    throw providerUnreachable();
  }
  const json: unknown = await response.json().catch(() => null);
  return {
    status: response.status,
    ok: response.ok,
    location: response.headers.get('location'),
    json,
  };
}

function refuseStatus({ status, json }: FloorResponse): void {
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
    throw new SignInError(SignInErrorCode.throttled, 'Too many sign-in attempts. Try again later.');
  }
  if (status === STATUS_UNAVAILABLE) {
    throw new SignInError(
      SignInErrorCode.serverBusy,
      'The service is busy. Try again in a moment.',
    );
  }
}

/** The code and state of the redirect, read without a URL parser: custom schemes parse unevenly. */
function redirectAnswer(redirect: string, redirectUri: string): FloorAnswer {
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
  return { kind: 'redirect', code, state };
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
