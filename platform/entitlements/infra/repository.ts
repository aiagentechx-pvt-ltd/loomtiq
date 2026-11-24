import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { allocation, entitlement } from './schema';

export type EntitlementRow = typeof entitlement.$inferSelect;
export type NewEntitlementRow = typeof entitlement.$inferInsert;
export type AllocationRow = typeof allocation.$inferSelect;

/** The tenant's plan for a product. `lock` takes the row for update until the transaction ends. */
export async function findEntitlement(
  tx: AppDatabase,
  tenantId: string,
  product: string,
  lock = false,
): Promise<EntitlementRow | undefined> {
  const query = tx
    .select()
    .from(entitlement)
    .where(and(eq(entitlement.tenantId, tenantId), eq(entitlement.product, product)));
  const [row] = await (lock ? query.for('update') : query);
  return row;
}

export async function insertEntitlement(
  tx: AppDatabase,
  row: NewEntitlementRow,
): Promise<EntitlementRow> {
  const [created] = await tx.insert(entitlement).values(row).returning();
  if (!created) {
    throw new Error('The entitlement insert returned no row.');
  }
  return created;
}

/**
 * Inserts the tenant's row for a product unless one exists. Returns the new row, or undefined
 * when a row was already there. A concurrent insert waits for the other transaction to end.
 */
export async function insertEntitlementIfMissing(
  tx: AppDatabase,
  row: NewEntitlementRow,
): Promise<EntitlementRow | undefined> {
  const [created] = await tx
    .insert(entitlement)
    .values(row)
    .onConflictDoNothing({ target: [entitlement.tenantId, entitlement.product] })
    .returning();
  return created;
}

/** Updates the row only while it is still at `version`. Undefined means someone changed it first. */
export async function updateEntitlement(
  tx: AppDatabase,
  id: string,
  version: number,
  changes: Partial<NewEntitlementRow>,
): Promise<EntitlementRow | undefined> {
  const [updated] = await tx
    .update(entitlement)
    .set(changes)
    .where(and(eq(entitlement.id, id), eq(entitlement.version, version)))
    .returning();
  return updated;
}

export async function findOpenAllocation(
  tx: AppDatabase,
  tenantId: string,
  product: string,
  kind: string,
  subject: string,
): Promise<AllocationRow | undefined> {
  const [row] = await tx
    .select()
    .from(allocation)
    .where(openSubject(tenantId, product, kind, subject));
  return row;
}

export async function countOpen(
  tx: AppDatabase,
  tenantId: string,
  product: string,
  kind: string,
): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(allocation)
    .where(
      and(
        eq(allocation.tenantId, tenantId),
        eq(allocation.product, product),
        eq(allocation.kind, kind),
        isNull(allocation.releasedAt),
      ),
    );
  return row?.total ?? 0;
}

export async function countOpenByKind(
  tx: AppDatabase,
  tenantId: string,
  product: string,
): Promise<Record<string, number>> {
  const rows = await tx
    .select({ kind: allocation.kind, total: count() })
    .from(allocation)
    .where(
      and(
        eq(allocation.tenantId, tenantId),
        eq(allocation.product, product),
        isNull(allocation.releasedAt),
      ),
    )
    .groupBy(allocation.kind);
  return Object.fromEntries(rows.map((row) => [row.kind, row.total]));
}

/**
 * Opens one unit. `allocated_at` is the database's `now()`. A second open row for the same
 * subject is ignored, so a retry leaves exactly one. Returns undefined when it was ignored.
 */
export async function insertAllocation(
  tx: AppDatabase,
  row: Omit<typeof allocation.$inferInsert, 'allocatedAt' | 'createdAt' | 'updatedAt'>,
): Promise<AllocationRow | undefined> {
  const [created] = await tx
    .insert(allocation)
    .values(row)
    .onConflictDoNothing({
      target: [allocation.tenantId, allocation.product, allocation.kind, allocation.subject],
      where: isNull(allocation.releasedAt),
    })
    .returning();
  return created;
}

/** Closes the subject's open unit at the database's `now()`. Undefined when none was open. */
export async function closeAllocation(
  tx: AppDatabase,
  tenantId: string,
  product: string,
  kind: string,
  subject: string,
  actorId: string,
): Promise<AllocationRow | undefined> {
  const [closed] = await tx
    .update(allocation)
    .set({
      releasedAt: sql`now()`,
      updatedBy: actorId,
      updatedAt: sql`now()`,
      version: sql`${allocation.version} + 1`,
    })
    .where(openSubject(tenantId, product, kind, subject))
    .returning();
  return closed;
}

function openSubject(tenantId: string, product: string, kind: string, subject: string) {
  return and(
    eq(allocation.tenantId, tenantId),
    eq(allocation.product, product),
    eq(allocation.kind, kind),
    eq(allocation.subject, subject),
    isNull(allocation.releasedAt),
  );
}
