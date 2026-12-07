import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import { REQUEST_ID_HEADER, resolveRequestId } from './request-id';
import { runWithRequestContext, type RequestWithPrincipal } from './request-context';

/** The parts of an Express request this middleware reads. */
type HttpRequest = IncomingMessage & RequestWithPrincipal & { originalUrl: string };

const NANOSECONDS_PER_MILLISECOND = 1_000_000n;

/** The path without the query string, which can hold search text. */
function pathOf(request: HttpRequest): string {
  return request.originalUrl.split('?')[0] ?? '';
}

/**
 * Gives each request an id, returns it in `X-Request-Id`, and writes one log line when
 * the response is done. The line holds the method, path, status and duration: no query
 * string, header, token or body.
 */
export function requestLogging(logger: Logger) {
  return (request: HttpRequest, response: ServerResponse, next: () => void): void => {
    const requestId = resolveRequestId(request.headers['x-request-id']);
    response.setHeader(REQUEST_ID_HEADER, requestId);
    const context = { requestId, request };
    const startedAt = process.hrtime.bigint();
    response.on('finish', () => {
      const durationMs = Number(
        (process.hrtime.bigint() - startedAt) / NANOSECONDS_PER_MILLISECOND,
      );
      runWithRequestContext(context, () =>
        logger.info(
          {
            method: request.method ?? '',
            path: pathOf(request),
            status: response.statusCode,
            duration_ms: durationMs,
          },
          'request completed',
        ),
      );
    });
    runWithRequestContext(context, next);
  };
}
