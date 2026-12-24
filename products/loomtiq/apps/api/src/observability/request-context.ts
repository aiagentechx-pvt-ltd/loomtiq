import { AsyncLocalStorage } from 'node:async_hooks';
import { isSpanContextValid, trace } from '@opentelemetry/api';

/** What the access guard leaves on the request once the caller is verified. */
export interface RequestWithPrincipal {
  accessPrincipal?: { auth: { tenantId: string; userId: string } | null };
}

export interface RequestContext {
  requestId: string;
  request: RequestWithPrincipal;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<Result>(context: RequestContext, work: () => Result): Result {
  return storage.run(context, work);
}

/**
 * The ids to put on a log line. Tenant and user are read from the verified auth the
 * access guard sets, never from a header, and only once that guard has run.
 */
export function requestLogIds(): Record<string, string> {
  const context = storage.getStore();
  if (!context) return activeSpanIds();
  const auth = context.request.accessPrincipal?.auth;
  return {
    ...activeSpanIds(),
    request_id: context.requestId,
    ...(auth ? { tenant_id: auth.tenantId, user_id: auth.userId } : {}),
  };
}

/** The trace and span a line belongs to, so a line leads to its trace. Empty when tracing is off. */
function activeSpanIds(): Record<string, string> {
  const span = trace.getActiveSpan()?.spanContext();
  return span && isSpanContextValid(span) ? { trace_id: span.traceId, span_id: span.spanId } : {};
}
