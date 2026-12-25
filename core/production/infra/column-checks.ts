import { sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { inventoryCommandLimits, inventoryReadLimits, recipeLimits } from '@loomtiq/contracts';

const UNIT_CODE_PATTERN = `^[A-Za-z0-9]{1,${inventoryReadLimits.unitCodeLength}}$`;
const CODE_PATTERN = `^[a-z0-9_]{1,${inventoryCommandLimits.codeLength}}$`;

// Every check here is true for null too, so a column that may be empty needs no check of its own.

/** Two columns that are filled together. The one check here that is never null. */
export const bothOrNeither = (first: AnyPgColumn, second: AnyPgColumn) =>
  sql`(${first} is null) = (${second} is null)`;

/** CHECK `column in ('a', 'b')` from a list of ours, never user input. */
export function inList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

export const isUnitCode = (column: SQL) => sql`${column} ~ ${sql.raw(`'${UNIT_CODE_PATTERN}'`)}`;

/** A code from a pack or from inventory, such as a reason or a lot attribute. */
export const isCode = (column: SQL) => sql`${column} ~ ${sql.raw(`'${CODE_PATTERN}'`)}`;

export const isStage = (column: SQL) =>
  sql`char_length(${column}) between 1 and ${sql.raw(String(recipeLimits.stageLength))}`;
