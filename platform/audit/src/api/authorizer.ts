import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';

export interface HistorySubject {
  readonly module: string;
  readonly entity: string;
  readonly entityId: string;
}

export interface HistoryAuthorizer {
  authorize(subject: HistorySubject): Promise<VerifiedAuthContext | null>;
}

/** Bound in the api host until the access module supplies the permission guard. */
export const denyAllHistoryAuthorizer: HistoryAuthorizer = {
  authorize() {
    return Promise.resolve(null);
  },
};

/** Bound in the api host until the org module supplies the scope resolver. */
export const unwiredScopeResolver: ScopeResolver = {
  resolve() {
    return Promise.reject(new Error('The scope resolver is wired with sign-in.'));
  },
};
