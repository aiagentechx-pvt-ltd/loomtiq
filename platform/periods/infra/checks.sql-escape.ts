import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/** CHECK constraint. The words are the status enum, not a statement. */
export function periodStatusCheck(column: SQLWrapper): SQL {
  return sql`${column} in ('open', 'soft_closed', 'closed')`;
}

/** CHECK constraint. `adjustment` is reserved for a later calendar type. */
export function periodKindCheck(column: SQLWrapper): SQL {
  return sql`${column} in ('regular', 'adjustment')`;
}
