import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';
import { z } from 'zod';
import { createScreenHttp, REQUEST_TIMEOUT_MS, RequestFailure } from './screen-http';

const printerSchema = z.object({ name: z.string() });
const printerRead = { schema: printerSchema, failureMessage: 'The printer could not be loaded.' };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** Rejects when the request is aborted, as `fetch` does, and never settles otherwise. */
function untilAborted(signal: AbortSignal | null | undefined): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => {
      reject(new DOMException('The request was aborted.', 'AbortError'));
    });
  });
}

/** An answer whose status arrives and whose body never does. */
function stalledAnswer(status: number, signal: AbortSignal | null | undefined): Response {
  const body = new ReadableStream({
    start: (controller) => {
      signal?.addEventListener('abort', () => {
        controller.error(new DOMException('The request was aborted.', 'AbortError'));
      });
    },
  });
  return new Response(body, { status });
}

function sentHeaders(fetchImpl: ReturnType<typeof vi.fn<typeof fetch>>, call: number): Headers {
  return new Headers(fetchImpl.mock.calls[call]?.[1]?.headers);
}

describe('screen http', () => {
  it('#161 a read returns the parsed data of the answer', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(answer({ ['data']: { name: 'A' } }));

    expect(await createScreenHttp(fetchImpl).read('/v1/printer', printerRead)).toEqual({
      name: 'A',
    });
    expect(fetchImpl.mock.calls[0]?.[1]?.credentials).toBe('same-origin');
  });

  it('#161 a read the server refuses throws the words of the screen', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(answer({}, 500));

    await expect(createScreenHttp(fetchImpl).read('/v1/printer', printerRead)).rejects.toThrow(
      'The printer could not be loaded.',
    );
  });

  it('#161 every call carries its own request id', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(answer({ ['data']: { name: 'A' } })));
    const http = createScreenHttp(fetchImpl);

    await http.read('/v1/printer', printerRead);
    await http.command('/v1/printer', { name: 'A' }, printerSchema);

    const first = sentHeaders(fetchImpl, 0).get('X-Request-Id');
    const second = sentHeaders(fetchImpl, 1).get('X-Request-Id');
    expect(first).toMatch(UUID);
    expect(second).toMatch(UUID);
    expect(second).not.toBe(first);
  });

  it('#161 a command posts its body as JSON and returns the parsed result', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(answer({ ['data']: { name: 'A' } }));

    const outcome = await createScreenHttp(fetchImpl).command(
      '/v1/printer',
      { name: 'A' },
      printerSchema,
    );

    expect(outcome).toEqual({ ok: true, result: { name: 'A' } });
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: '{"name":"A"}' });
    expect(sentHeaders(fetchImpl, 0).get('content-type')).toBe('application/json');
  });

  it('#161 a coded refusal of a command is returned', async () => {
    const refusal = { code: 'printer_unreachable', message: 'The printer did not answer.' };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(answer(refusal, 422));

    const outcome = await createScreenHttp(fetchImpl).command('/v1/print', {}, printerSchema);

    expect(outcome).toEqual({ ok: false, failure: refusal });
  });

  it('#161 an error page instead of a refusal leaves the command not judged', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));

    await expect(
      createScreenHttp(fetchImpl).command('/v1/print', {}, printerSchema),
    ).rejects.toBeInstanceOf(CommandNotJudgedError);
  });

  it('#161 a call that reaches no server becomes a coded failure', async () => {
    const offline = new TypeError('Failed to fetch');
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(offline);

    const failure = await createScreenHttp(fetchImpl)
      .command('/v1/print', {}, printerSchema)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RequestFailure);
    expect(failure).toMatchObject({
      code: 'network_error',
      cause: offline,
      requestId: sentHeaders(fetchImpl, 0).get('X-Request-Id'),
    });
  });
});

describe('screen http when the server does not answer in time', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('#161 AC1 a timed-out call becomes a coded failure', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation((_path, init) => untilAborted(init?.signal));
    const call = createScreenHttp(fetchImpl).read('/v1/printer', printerRead);
    const expected = expect(call).rejects.toMatchObject({
      name: 'RequestFailure',
      code: 'request_timeout',
    });

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);

    await expected;
  });

  it.each([200, 500])(
    '#161 AC1 a %i answer whose body never arrives is a timeout too',
    async (status) => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockImplementation((_path, init) => Promise.resolve(stalledAnswer(status, init?.signal)));
      const call = createScreenHttp(fetchImpl).command('/v1/print', {}, printerSchema);
      const expected = expect(call).rejects.toMatchObject({ code: 'request_timeout' });

      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);

      await expected;
    },
  );

  it('#161 an answered call leaves no timer behind', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(answer({ ['data']: { name: 'A' } }));

    await createScreenHttp(fetchImpl).read('/v1/printer', printerRead);

    expect(vi.getTimerCount()).toBe(0);
  });
});
