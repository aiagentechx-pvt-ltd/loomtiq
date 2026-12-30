import { z } from 'zod';
import { SignInError, SignInErrorCode } from '../sign-in/sign-in-error';
import { withTimeLimit } from '../time-limit';
import { FieldApiError, FieldApiErrorKind } from './field-api-error';
import {
  API_VERSION_PATH,
  createFileUpload,
  UPLOAD_TIMEOUT_MS,
  type BytesRequest,
  type FieldFile,
  type UploadRules,
} from './file-upload';

export { FieldApiError, FieldApiErrorKind };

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

const JSON_HEADERS = { 'content-type': 'application/json' };
/** The path of the bytes carries a token that allows the upload, so no error may name it. */
const UPLOAD_NAME = 'the file upload';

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
  /** GET `path` and parse the whole answer with `schema`, for a read that has no `{ data }`, such as `/auth/menu`. */
  readPlain<T>(path: string, schema: z.ZodType<T>): Promise<T>;
  /** POST `body` as JSON to `path`, unwrap `{ data }` and parse it with `schema`. */
  send<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<T>;
  /**
   * Uploads a file and returns the finished upload, parsed with the rules' `schema`. After a failure,
   * send the same file object again: an upload that arrived is finished, not repeated.
   */
  upload<T>(file: FieldFile, rules: UploadRules<T>): Promise<T>;
}

export function createFieldApi(input: FieldApiInput): FieldApi {
  const send: FieldApi['send'] = (path, body, schema) =>
    request(
      input,
      {
        path,
        method: 'POST',
        body: JSON.stringify(body),
        timeoutMs: COMMAND_TIMEOUT_MS,
      },
      schema,
    );
  return {
    read: (path, schema) =>
      request(input, { path, method: 'GET', timeoutMs: READ_TIMEOUT_MS }, schema),
    readPlain: (path, schema) =>
      request(
        input,
        { path, method: 'GET', timeoutMs: READ_TIMEOUT_MS, hasNoEnvelope: true },
        schema,
      ),
    send,
    upload: createFileUpload({ send, sendBytes: (request) => sendBytes(input, request) }),
  };
}

interface RequestOptions {
  path: string;
  method: string;
  body?: string;
  timeoutMs: number;
  /** The answer is the value itself, not `{ data }`. */
  hasNoEnvelope?: true;
}

/** One request to our own API, with the person's token. */
interface ApiCall {
  path: string;
  /** How an error names the request; the path when absent. */
  name?: string;
  method: string;
  body?: string | Uint8Array<ArrayBuffer>;
  headers?: Record<string, string>;
  signal: AbortSignal;
}

/** The ticket's address is a path when our own API stores the bytes; a file store has a full address. */
function sendBytes(input: FieldApiInput, request: BytesRequest): Promise<void> {
  return request.url.startsWith('/') ? sendToApi(input, request) : sendToFileStore(input, request);
}

function sendToApi(input: FieldApiInput, request: BytesRequest): Promise<void> {
  const { url, method, headers, bytes } = request;
  return withTimeLimit(
    UPLOAD_TIMEOUT_MS,
    async (signal) => {
      const response = await call(input, {
        path: `${API_VERSION_PATH}${url}`,
        name: UPLOAD_NAME,
        method,
        headers,
        body: bytes,
        signal,
      });
      if (!response.ok) {
        throw await failureOf(UPLOAD_NAME, response);
      }
    },
    () =>
      new FieldApiError(
        FieldApiErrorKind.unreachable,
        `The file was not sent within ${UPLOAD_TIMEOUT_MS} ms.`,
      ),
  );
}

/**
 * The address itself allows the upload, so the person's token never goes to the store. Its failures
 * are `failed` with no status: our own API may be reachable, and a 403 of the store says nothing
 * about the person.
 */
function sendToFileStore(input: FieldApiInput, request: BytesRequest): Promise<void> {
  const { url, method, headers, bytes } = request;
  const fetchImpl = input.fetchImpl ?? fetch;
  const storeFailed = (reason: string) =>
    new FieldApiError(FieldApiErrorKind.failed, `The file was not stored: ${reason}.`);
  return withTimeLimit(
    UPLOAD_TIMEOUT_MS,
    async (signal) => {
      const response = await fetchImpl(url, {
        method,
        headers,
        body: bytes,
        signal,
        credentials: 'omit',
      }).catch(() => {
        throw storeFailed('the file store could not be reached');
      });
      if (!response.ok) {
        throw storeFailed(`status ${response.status}`);
      }
    },
    () => storeFailed(`no answer within ${UPLOAD_TIMEOUT_MS} ms`),
  );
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
  const body = await readJson(response);
  const answer = { path: options.path, status: response.status };
  return parsedWith(schema, options.hasNoEnvelope ? body : unwrapped(body, answer), answer);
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

async function call(input: FieldApiInput, options: ApiCall): Promise<Response> {
  const { path, name = path, method, body, headers = JSON_HEADERS, signal } = options;
  const fetchImpl = input.fetchImpl ?? fetch;
  const token = await tokenFor(input, name);
  // The caller has already been told the outcome is unknown, so a late token must not send the command.
  if (signal.aborted) {
    throw new FieldApiError(FieldApiErrorKind.unreachable, `The time limit of ${name} ran out.`);
  }
  try {
    return await fetchImpl(`${input.apiBaseUrl}${path}`, {
      method,
      body,
      signal,
      headers: { ...headers, authorization: `Bearer ${token}` },
    });
  } catch {
    throw new FieldApiError(
      FieldApiErrorKind.unreachable,
      `The server could not be reached for ${name}.`,
    );
  }
}

function unwrapped(body: unknown, { path, status }: { path: string; status: number }): unknown {
  const envelope = envelopeSchema.safeParse(body);
  if (!envelope.success) {
    throw failed(path, status, 'the response has no data envelope');
  }
  return envelope.data['data'];
}

function parsedWith<T>(
  schema: z.ZodType<T>,
  value: unknown,
  { path, status }: { path: string; status: number },
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.join('.') || 'data';
    throw failed(path, status, `the response does not match at ${where}`);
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
