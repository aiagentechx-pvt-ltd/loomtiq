import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';

/**
 * A supplier user's access row, written as the access module's own tests write it
 * (purchasing imports no access code). The row is what `access.session_party_id()` reads.
 */
export async function insertSupplierUserRow(
  tx: AppDatabase,
  row: { tenantId: string; userId: string; supplierId: string },
): Promise<void> {
  const code = `SUP-${row.userId}`;
  await tx.execute(sql`
    insert into access.app_user
      (id, tenant_id, created_by, updated_by, employee_code, employee_code_key, display_name, user_kind, party_id)
    values
      (${row.userId}, ${row.tenantId}, ${row.userId}, ${row.userId}, ${code}, ${code.toLowerCase()}, 'SUP-0001.asha', 'supplier', ${row.supplierId})
  `);
}

/** The plan of a read of one purchasing table, as text, for the InitPlan check. */
export async function explainSelect(tx: AppDatabase, table: string): Promise<string> {
  const result = await tx.execute<{ 'QUERY PLAN': string }>(
    sql`explain select id from ${sql.identifier('purchasing')}.${sql.identifier(table)}`,
  );
  return result.rows.map((row) => row['QUERY PLAN']).join('\n');
}
