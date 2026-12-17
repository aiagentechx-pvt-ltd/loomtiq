import { and, eq, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { appUser, rolePermission, scopeAssignment } from './schema';

/** A branch and the company it belongs to. */
export interface BranchPlace {
  readonly branchId: string;
  readonly companyId: string;
}

/**
 * The active people who hold a permission at a branch: through a role assigned at that branch,
 * its company, or the whole tenant. One query, each person once. The caller reads the branch's
 * company from the organisation module. Assignments to an org unit are not counted yet (#605).
 */
export async function usersHoldingPermissionAtBranch(
  tx: AppDatabase,
  permissionKey: string,
  place: BranchPlace,
): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ userId: scopeAssignment.userId })
    .from(scopeAssignment)
    .innerJoin(
      rolePermission,
      and(
        eq(rolePermission.roleId, scopeAssignment.roleId),
        eq(rolePermission.permissionKey, permissionKey),
      ),
    )
    .innerJoin(appUser, and(eq(appUser.id, scopeAssignment.userId), eq(appUser.active, true)))
    .where(
      or(
        eq(scopeAssignment.level, 'corporate'),
        and(eq(scopeAssignment.level, 'branch'), eq(scopeAssignment.branchId, place.branchId)),
        and(eq(scopeAssignment.level, 'company'), eq(scopeAssignment.companyId, place.companyId)),
      ),
    )
    .orderBy(scopeAssignment.userId);
  return rows.map((row) => row.userId);
}
