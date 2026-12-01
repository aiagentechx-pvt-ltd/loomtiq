import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { listAssignments, permissionKeys, findRole } from '../infra/repository';
import { role, scopeAssignment } from '../infra/schema';

/**
 * The permission keys a user holds through their active roles. Wraps the same
 * assignment → role → `permissionKeys` path the request guard uses in
 * `establish` (HOST-2 exception to the api-only rule).
 */
export async function grantedKeysOf(
  tx: AppDatabase,
  userId: string,
): Promise<ReadonlySet<string>> {
  const assignments = await listAssignments(tx, userId);
  const keys = new Set<string>();
  for (const assignment of assignments) {
    const found = await findRole(tx, assignment.roleId);
    if (found?.active !== true) {
      continue;
    }
    for (const key of await permissionKeys(tx, found.id)) {
      keys.add(key);
    }
  }
  return keys;
}

export interface BootstrapOwner {
  readonly tenantId: string;
  readonly userId: string;
}

/**
 * Corporate assignments whose role is the active development `owner` role.
 * Row-level security limits the rows to the open tenant. HOST-2 exception.
 */
export async function bootstrapOwnersOf(tx: AppDatabase): Promise<readonly BootstrapOwner[]> {
  const rows = await tx
    .select({
      tenantId: scopeAssignment.tenantId,
      userId: scopeAssignment.userId,
    })
    .from(scopeAssignment)
    .innerJoin(role, eq(role.id, scopeAssignment.roleId))
    .where(
      and(
        eq(scopeAssignment.level, 'corporate'),
        eq(role.code, 'owner'),
        eq(role.active, true),
      ),
    );
  return rows;
}
