import { sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
export function checkInList(column: PgColumn, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/** The number lies between `min` and `max`, both included. */
export function between(column: PgColumn | SQL, min: number, max: number): SQL {
  return sql`${column} between ${sql.raw(String(min))} and ${sql.raw(String(max))}`;
}

/** The text has 1 to `max` characters and is not only spaces. */
export function textOfLength(column: PgColumn, max: number): SQL {
  return sql`${between(sql`char_length(${column})`, 1, max)} and btrim(${column}) <> ''`;
}
