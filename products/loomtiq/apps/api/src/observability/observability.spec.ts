import { Writable } from 'node:stream';
import { createLogger, PinoNestLogger } from './logger';
import { resolveRequestId } from './request-id';
import { requestLogging } from './request-logging';
import type { RequestWithPrincipal } from './request-context';

const tenantId = '0197a000-0000-7000-8000-000000000001';
const userId = '0197a000-0000-7000-8000-000000000002';

function capture(): { lines: () => Record<string, unknown>[]; stream: Writable } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  return {
    stream,
    lines: () =>
      chunks
        .join('')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
  };
}

/** A request and response pair that behave as far as the middleware looks. */
function exchange(headers: Record<string, string>, url: string) {
  const listeners: Record<string, () => void> = {};
  const responseHeaders: Record<string, string> = {};
  const request = {
    method: 'GET',
    originalUrl: url,
    headers,
  } as unknown as Parameters<ReturnType<typeof requestLogging>>[0] & RequestWithPrincipal;
  const response = {
    statusCode: 200,
    setHeader: (name: string, value: string) => {
      responseHeaders[name] = value;
    },
    on: (event: string, listener: () => void) => {
      listeners[event] = listener;
    },
  } as unknown as Parameters<ReturnType<typeof requestLogging>>[1];
  return { request, response, responseHeaders, finish: () => listeners['finish']?.() };
}

describe('request ids', () => {
  it('keeps a client id of the accepted shape', () => {
    expect(resolveRequestId('client.req_id-12345')).toBe('client.req_id-12345');
  });

  it.each(['short', 'has space inside', 'x'.repeat(129), 'bad\nline-break', ''])(
    'replaces the client id %j with a UUID',
    (clientValue) => {
      expect(resolveRequestId(clientValue)).toMatch(/^[0-9a-f-]{36}$/);
    },
  );

  it('issues a UUID when the client sent none', () => {
    expect(resolveRequestId(undefined)).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('request logging', () => {
  it('#155 TC2 the line carries the request, tenant and user ids and no query string', () => {
    const { stream, lines } = capture();
    const middleware = requestLogging(createLogger(stream));
    const { request, response, responseHeaders, finish } = exchange(
      { 'x-request-id': 'client-id-0001' },
      '/v1/items?search=secret-text',
    );

    middleware(request, response, () => {
      request.accessPrincipal = { auth: { tenantId, userId } };
    });
    finish();

    expect(responseHeaders['X-Request-Id']).toBe('client-id-0001');
    const [line] = lines();
    expect(line).toMatchObject({
      request_id: 'client-id-0001',
      tenant_id: tenantId,
      user_id: userId,
      method: 'GET',
      path: '/v1/items',
      status: 200,
    });
    expect(JSON.stringify(line)).not.toContain('secret-text');
  });

  it('#155 TC2 a request that never signed in has a request id and no tenant or user', () => {
    const { stream, lines } = capture();
    const middleware = requestLogging(createLogger(stream));
    const { request, response, finish } = exchange({}, '/health');

    middleware(request, response, () => undefined);
    finish();

    const [line] = lines();
    expect(line?.['request_id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(line).not.toHaveProperty('tenant_id');
    expect(line).not.toHaveProperty('user_id');
  });

  it('routes a Nest logger call through the same JSON logger', () => {
    const { stream, lines } = capture();
    new PinoNestLogger(createLogger(stream)).error('It broke', 'stack text', 'Billing');

    expect(lines()[0]).toMatchObject({
      level: 50,
      msg: 'It broke',
      context: 'Billing',
      stack: 'stack text',
    });
  });
});
