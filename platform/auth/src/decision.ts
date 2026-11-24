import {
  assertVerifiedAuth,
  type ResolvedScope,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import type { PermissionCatalogue } from './catalogue';
import { AuthError, AuthErrorCode } from './errors';

/**
 * A route with a permission is allowed only when the catalogue knows the key,
 * the active assignment's role grants it, and the scope resolver agrees with
 * that assignment. Request fields are not an argument.
 */
export function assertPermission(input: {
  catalogue: PermissionCatalogue;
  granted: ReadonlySet<string>;
  permission: string;
  auth: VerifiedAuthContext;
  scope: ResolvedScope;
}): void {
  assertVerifiedAuth(input.auth);
  if (!input.catalogue.has(input.permission) || !input.granted.has(input.permission)) {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${input.permission}.`);
  }
  assertAssignmentInScope(input.auth, input.scope);
}

export function assertAssignmentInScope(auth: VerifiedAuthContext, scope: ResolvedScope): void {
  switch (auth.assignment.level) {
    case 'branch':
      if (!scope.branchIds.includes(auth.assignment.branchId)) {
        throw new AuthError(
          AuthErrorCode.outsideScope,
          'The active branch is outside the resolved scope.',
        );
      }
      return;
    case 'company':
      if (!scope.companyIds.includes(auth.assignment.companyId)) {
        throw new AuthError(
          AuthErrorCode.outsideScope,
          'The active company is outside the resolved scope.',
        );
      }
      return;
    case 'unit':
      // The resolver turned the unit into branch and company ids. There is no unit id in the scope to
      // compare. A unit with no branch today (a new region) passes with an empty scope: row-level
      // security then grants nothing, and the user still gets a menu.
      return;
    case 'corporate':
      return;
    default: {
      const unknown: never = auth.assignment;
      throw new Error(`Unknown scope assignment ${JSON.stringify(unknown)}.`);
    }
  }
}
