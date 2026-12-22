import { AsyncLocalStorage } from 'node:async_hooks';
import type {
  ResolvedScope,
  ScopeAssignment,
  ScopeResolver,
  VerifiedAuthContext,
} from '@loomtiq/tenancy';

type RequestScopes = Map<string, Promise<ResolvedScope>>;

const storage = new AsyncLocalStorage<RequestScopes>();

/** Runs `work` with a fresh scope map, so the scopes read inside it are forgotten when the request ends. */
export function runWithRequestScope<Result>(work: () => Result): Result {
  return storage.run(new Map(), work);
}

/** The part of the request the access guard fills in once the caller is verified. */
interface RequestWithSignedIn {
  accessPrincipal?: { auth: VerifiedAuthContext | null };
}

const requests = new AsyncLocalStorage<RequestWithSignedIn>();

/**
 * Express middleware: every route of the host runs inside its own request scope, and the request
 * stays reachable so `signedInAuth` can name the caller once the access guard has run.
 */
export function requestScopeMiddleware(
  request: RequestWithSignedIn,
  _response: unknown,
  next: () => void,
) {
  runWithRequestScope(() => requests.run(request, next));
}

/** The verified auth of the request being served, or null outside a request or before sign-in. */
export function signedInAuth(): VerifiedAuthContext | null {
  return requests.getStore()?.accessPrincipal?.auth ?? null;
}

function assignmentKey(assignment: ScopeAssignment): string {
  switch (assignment.level) {
    case 'branch':
      return `branch:${assignment.branchId}`;
    case 'company':
      return `company:${assignment.companyId}`;
    case 'unit':
      return `unit:${assignment.unitId}`;
    case 'corporate':
      return 'corporate';
  }
}

function scopeKey(auth: VerifiedAuthContext): string {
  return `${auth.tenantId}|${auth.userId}|${assignmentKey(auth.assignment)}`;
}

/**
 * Within one request, the same tenant, user and assignment are read once and every later ask gets
 * that answer. Outside a request scope, or after the request ends, `inner` is called every time,
 * so a reorganisation reaches a user on their next request.
 */
export function requestScopedResolver(inner: ScopeResolver): ScopeResolver {
  return {
    resolve: (auth) => {
      const scopes = storage.getStore();
      if (!scopes) {
        return inner.resolve(auth);
      }
      const key = scopeKey(auth);
      const known = scopes.get(key);
      if (known) {
        return known;
      }
      const pending = inner.resolve(auth);
      scopes.set(key, pending);
      // A failed read is not kept: the next ask tries again.
      pending.catch(() => {
        if (scopes.get(key) === pending) {
          scopes.delete(key);
        }
      });
      return pending;
    },
  };
}
