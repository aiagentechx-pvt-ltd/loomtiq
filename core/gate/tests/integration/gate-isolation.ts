import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import type { SeededTenant, TenantIsolationSubject } from '@loomtiq/testing';
import { home } from './gate-fixture';

type IdentifiedTable = PgTable & { id: PgColumn; updatedBy: PgColumn };

/** A branch-owned gate table for the two-tenant isolation suite. `insertRow` gives the id of the row it wrote. */
export function isolationSubject(
  table: IdentifiedTable,
  name: string,
  insertRow: (tx: AppDatabase, tenant: SeededTenant) => Promise<string>,
): TenantIsolationSubject {
  return {
    name: `gate.${name}`,
    schema: 'gate',
    table: name,
    ownership: 'branch',
    insertOwn: insertRow,
    readById: async (tx, id) => (await tx.select().from(table).where(eq(table.id, id)))[0] ?? null,
    updateById: async (tx, id) =>
      (
        await tx
          .update(table)
          .set({ updatedBy: home().user.id })
          .where(eq(table.id, id))
          .returning({ id: table.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      await insertRow(tx, victim);
    },
  };
}
