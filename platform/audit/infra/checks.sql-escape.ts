import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/** CHECK constraint. The words are the action enum, not a statement. */
export function auditActionCheck(column: SQLWrapper): SQL {
  return sql`${column} in ('insert', 'update', 'delete')`;
}
