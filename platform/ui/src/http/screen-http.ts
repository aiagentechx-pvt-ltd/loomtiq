import {
  readCommandRefusal,
  readWriteSuccessData,
  type WriteFailureBody,
} from '@loomtiq/write/envelope';
import type { z } from 'zod';
import { newCommandId } from '../commands/command-id';

/** How long a call may take, from sending it to the last byte of the answer. */
export const REQUEST_TIMEOUT_MS = 30_000;

const FAILURE_MESSAGES = {
  request_timeout: `The server did not answer within ${REQUEST_TIMEOUT_MS / 1000} seconds.`,
  network_error: 'The connection to the server failed.',
} as const;

/**
 * A call that got no complete answer. The server may still have done the work, so it carries no
 * `outcome`: `useHeldCommand` then keeps the command id, and sending again is safe.
 */
export class RequestFailure extends Error {
  constructor(
    readonly code: keyof typeof FAILURE_MESSAGES,
    /** The `X-Request-Id` of the call, as in the api log, so a support ticket can name it. */
    readonly requestId: string,
    cause: unknown,
  ) {
    super(FAILURE_MESSAGES[code], { cause });
    this.name = 'RequestFailure';
  }
}

/** What the server said about a command: its result, or why it refused. */
type CommandOutcome<Result> =
  { ok: true; result: Result } | { ok: false; failure: WriteFailureBody };

interface ReadOptions<Result> {
  schema: z.ZodType<Result>;
  /** The error to throw when the server answers with anything but success. */
  failureMessage: string;
}

interface ScreenHttp {
  /** Reads the `data` of an answer. */
  read<Result>(path: string, options: ReadOptions<Result>): Promise<Result>;
  /** Posts a command. An answer that does not judge it throws `CommandNotJudgedError`. */
  command<Result>(
    path: string,
    command: object,
    schema: z.ZodType<Result>,
  ): Promise<CommandOutcome<Result>>;
}

interface Answer {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

/** Sends one call and waits for the whole body, so the timeout covers a body that stalls. */
async function exchange(fetchImpl: typeof fetch, path: string, init: RequestInit): Promise<Answer> {
  // Only the UUID format is shared with a command id: this one is new on every send, retries too.
  const requestId = newCommandId();
  const abort = new AbortController();
  const timer = setTimeout(() => {
    abort.abort();
  }, REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'X-Request-Id': requestId },
      signal: abort.signal,
    });
    const body = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      // Parsed when read, and as a rejection: an error page is an answer, not a network error, and
      // `readCommandRefusal` then says that the command was not judged.
      json: async () => JSON.parse(body),
    };
  } catch (error) {
    throw new RequestFailure(
      abort.signal.aborted ? 'request_timeout' : 'network_error',
      requestId,
      error,
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The HTTP client for a module's `http-*-api.ts`. Every call has a request id and a timeout, and
 * one that gets no complete answer throws a `RequestFailure`. The shell proxies the paths to the api.
 */
export function createScreenHttp(fetchImpl: typeof fetch = fetch): ScreenHttp {
  return {
    async read(path, { schema, failureMessage }) {
      const answer = await exchange(fetchImpl, path, {});
      if (!answer.ok) {
        throw new Error(failureMessage);
      }
      return schema.parse(await readWriteSuccessData(answer));
    },
    async command(path, command, schema) {
      const answer = await exchange(fetchImpl, path, {
        method: 'POST',
        body: JSON.stringify(command),
      });
      if (!answer.ok) {
        return { ok: false, failure: await readCommandRefusal(answer) };
      }
      return { ok: true, result: schema.parse(await readWriteSuccessData(answer)) };
    },
  };
}
