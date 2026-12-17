import { and, eq, inArray, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { appUser, rolePermission, scopeAssignment } from './schema';

/** A branch, the company it belongs to, and the org units it sits under today. */
export interface BranchPlace {
  readonly branchId: string;
  readonly companyId: string;
  readonly unitIds: readonly string[];
}

/**
 * The active people who hold a permission at a branch: through a role assigned at that branch,
 * its company, an org unit it sits under, or the whole tenant. One query, each person once. The
 * caller reads the branch's company and units from the organisation module.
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
        // An empty `in ()` is not valid SQL, so no units means no unit condition.
        place.unitIds.length === 0
          ? undefined
          : and(
              eq(scopeAssignment.level, 'unit'),
              inArray(scopeAssignment.unitId, [...place.unitIds]),
            ),
      ),
    )
    .orderBy(scopeAssignment.userId);
  return rows.map((row) => row.userId);
}
