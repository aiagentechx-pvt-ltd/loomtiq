import {
  assertVerifiedAuth,
  verifiedAuthOnly,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { toScopeAssignment, type AssignmentRow } from '../domain/selection';

/**
 * The active branches a user's assignments reach today, from the scope resolver. A unit that
 * resolves to no branch contributes none. The assignments may not be stored yet (a user being
 * made), so only their level and target are read.
 */
export async function scopeBranchIds(
  resolver: ScopeResolver,
  identity: { tenantId: string; userId: string },
  assignments: readonly Pick<AssignmentRow, 'level' | 'branchId' | 'companyId' | 'unitId'>[],
): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const assignment of assignments) {
    const auth: VerifiedAuthContext = verifiedAuthOnly({
      tenantId: identity.tenantId,
      userId: identity.userId,
      assignment: toScopeAssignment({ id: '', roleId: '', ...assignment }),
    });
    assertVerifiedAuth(auth);
    for (const branchId of (await resolver.resolve(auth)).branchIds) {
      ids.add(branchId);
    }
  }
  return ids;
}
