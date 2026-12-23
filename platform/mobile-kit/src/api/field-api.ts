import { z } from 'zod';
import { SignInError, SignInErrorCode } from '../sign-in/sign-in-error';
import { withTimeLimit } from '../time-limit';

export const FieldApiErrorKind = {
  unreachable: 'unreachable',
  signedOut: 'signed-out',
  forbidden: 'forbidden',
  notFound: 'not-found',
  refused: 'refused',
  failed: 'failed',
} as const;

export type FieldApiErrorKind = (typeof FieldApiErrorKind)[keyof typeof FieldApiErrorKind];

export interface FieldApiErrorDetails {
  status?: number;
  /** The stable refusal code of a 422, such as `route_not_allowed`. */
  code?: string;
  /** The first field a 422 names. */
  field?: string;
  /** The message of that field: for a 400 it is the sentence to show, the top message being general. */
  fieldMessage?: string;
}

export class FieldApiError extends Error {
  readonly kind: FieldApiErrorKind;
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly field: string | undefined;
  readonly fieldMessage: string | undefined;

  constructor(kind: FieldApiErrorKind, message: string, details: FieldApiErrorDetails = {}) {
    super(message);
    this.name = 'FieldApiError';
    this.kind = kind;
    this.status = details.status;
    this.code = details.code;
    this.field = details.field;
    this.fieldMessage = details.fieldMessage;
  }
}

const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_UNPROCESSABLE = 422;
const HTTP_BAD_REQUEST = 400;
const HTTP_CONFLICT = 409;
/** A coded answer to these is the server refusing the request, with its code and field. */
const REFUSAL_STATUSES = new Set([HTTP_BAD_REQUEST, HTTP_CONFLICT, HTTP_UNPROCESSABLE]);
/**
 * The server rolled this send back to let a concurrent write finish. That does not refuse the
 * command: an earlier send of it may still be applied, so the screen must keep its id.
 */
const RETRYABLE_CONFLICT_CODE = 'write_conflict_retry';

/** A read that is not answered by now is a network failure. */
export const READ_TIMEOUT_MS = 15_000;
/** A command that is not answered by now has an unknown outcome: the screen retries it with the same command id. */
export const COMMAND_TIMEOUT_MS = 30_000;

const envelopeSchema = z.object({ ['data']: z.unknown() });
const refusalSchema = z.object({
  code: z.string(),
  message: z.string(),
  fields: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
});

export interface FieldApiInput {
  /** The API origin, such as `https://api.example.com`. */
  apiBaseUrl: string;
  /** The signed-in person's access token for the next request. */
  accessToken: () => Promise<string>;
  fetchImpl?: typeof fetch;
}

export interface FieldApi {
  /** GET `path`, unwrap `{ data }` and parse it with `schema`. */
  read<T>(path: string, schema: z.ZodType<T>): Promise<T>;
  /** POST `body` as JSON to `path`, unwrap `{ data }` and parse it with `schema`. */
  send<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<T>;
}

export function createFieldApi(input: FieldApiInput): FieldApi {
  return {
    read: (path, schema) =>
      request(input, { path, method: 'GET', timeoutMs: READ_TIMEOUT_MS }, schema),
    send: (path, body, schema) =>
      request(
        input,
        {
          path,
          method: 'POST',
          body: JSON.stringify(body),
          timeoutMs: COMMAND_TIMEOUT_MS,
        },
        schema,
      ),
  };
}

interface RequestOptions {
  path: string;
  method: string;
  body?: string;
  timeoutMs: number;
}

async function request<T>(
  input: FieldApiInput,
  options: RequestOptions,
  schema: z.ZodType<T>,
): Promise<T> {
  const { path, timeoutMs } = options;
  return withTimeLimit(
    timeoutMs,
    (signal) => answered(input, { ...options, signal }, schema),
    () =>
      new FieldApiError(
        FieldApiErrorKind.unreachable,
        `The server did not answer ${path} within ${timeoutMs} ms.`,
      ),
  );
}

async function answered<T>(
  input: FieldApiInput,
  options: RequestOptions & { signal: AbortSignal },
  schema: z.ZodType<T>,
): Promise<T> {
  const response = await call(input, options);
  if (!response.ok) {
    throw await failureOf(options.path, response);
  }
  return parseData(options.path, response, schema);
}

/** The bearer token; a sign-in that has ended is signed-out, never a network failure. */
async function tokenFor(input: FieldApiInput, path: string): Promise<string> {
  try {
    return await input.accessToken();
  } catch (error) {
    if (error instanceof SignInError && error.code === SignInErrorCode.signedOut) {
      throw new FieldApiError(FieldApiErrorKind.signedOut, `Signed out at ${path}.`);
    }
    throw error;
  }
}

async function call(
  input: FieldApiInput,
  options: RequestOptions & { signal: AbortSignal },
): Promise<Response> {
  const { path, method, body, signal } = options;
  const fetchImpl = input.fetchImpl ?? fetch;
  const token = await tokenFor(input, path);
  // The caller has already been told the outcome is unknown, so a late token must not send the command.
  if (signal.aborted) {
    throw new FieldApiError(FieldApiErrorKind.unreachable, `The time limit of ${path} ran out.`);
  }
  try {
    return await fetchImpl(`${input.apiBaseUrl}${path}`, {
      method,
      body,
      signal,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
    });
  } catch {
    throw new FieldApiError(
      FieldApiErrorKind.unreachable,
      `The server could not be reached for ${path}.`,
    );
  }
}

async function parseData<T>(path: string, response: Response, schema: z.ZodType<T>): Promise<T> {
  const envelope = envelopeSchema.safeParse(await readJson(response));
  if (!envelope.success) {
    throw failed(path, response.status, 'the response has no data envelope');
  }
  const parsed = schema.safeParse(envelope.data['data']);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.join('.') || 'data';
    throw failed(path, response.status, `the response does not match at ${where}`);
  }
  return parsed.data;
}

async function failureOf(path: string, response: Response): Promise<FieldApiError> {
  const { status } = response;
  // Every error answer may carry { code, message, fields }; the code stays on the error.
  const body = refusalSchema.safeParse(await readJson(response));
  const code = body.success ? body.data.code : undefined;
  if (status === HTTP_UNAUTHORIZED) {
    return new FieldApiError(FieldApiErrorKind.signedOut, `Signed out at ${path}.`, {
      status,
      code,
    });
  }
  if (status === HTTP_FORBIDDEN) {
    return new FieldApiError(FieldApiErrorKind.forbidden, `Not allowed at ${path}.`, {
      status,
      code,
    });
  }
  if (status === HTTP_NOT_FOUND) {
    return new FieldApiError(FieldApiErrorKind.notFound, `Nothing found at ${path}.`, {
      status,
      code,
    });
  }
  if (body.success && body.data.code === RETRYABLE_CONFLICT_CODE) {
    return new FieldApiError(FieldApiErrorKind.failed, body.data.message, { status, code });
  }
  if (REFUSAL_STATUSES.has(status) && body.success) {
    return new FieldApiError(FieldApiErrorKind.refused, body.data.message, {
      status,
      code: body.data.code,
      field: body.data.fields?.[0]?.field,
      fieldMessage: body.data.fields?.[0]?.message,
    });
  }
  return failed(path, status, `status ${status}`);
}

function failed(path: string, status: number, reason: string): FieldApiError {
  return new FieldApiError(FieldApiErrorKind.failed, `Request ${path} failed: ${reason}.`, {
    status,
  });
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}
