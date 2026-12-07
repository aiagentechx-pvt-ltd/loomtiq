import { AsyncLocalStorage } from 'node:async_hooks';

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
  if (!context) return {};
  const auth = context.request.accessPrincipal?.auth;
  return {
    request_id: context.requestId,
    ...(auth ? { tenant_id: auth.tenantId, user_id: auth.userId } : {}),
  };
}
