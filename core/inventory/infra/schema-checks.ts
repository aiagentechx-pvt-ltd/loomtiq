import { sql, type SQL } from 'drizzle-orm';
import { numeric } from 'drizzle-orm/pg-core';

/**
 * NUMERIC(28,12) conversion factor as an exact decimal string.
 * `@loomtiq/quantity/columns` has no factor helper yet.
 */
export function conversionFactorColumn(name: string) {
  return numeric(name, { precision: 28, scale: 12, mode: 'string' });
}

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
export function checkInList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}
