import { sql, type SQL } from 'drizzle-orm';
import { inventoryReadLimits } from '@loomtiq/contracts';

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
export function checkInList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/** A unit code is 1 to 10 letters or digits, as the contract says. */
export function unitCodeCheck(column: SQL): SQL {
  const pattern = `^[A-Za-z0-9]{1,${inventoryReadLimits.unitCodeLength}}$`;
  return sql`${column} ~ ${sql.raw(`'${pattern}'`)}`;
}

/** Partial unique index: a supplier document only while the receipt is draft or submitted. */
export function liveSupplierDocumentWhere(supplierDocumentRef: SQL, status: SQL): SQL {
  return sql`${supplierDocumentRef} is not null and ${status} in ('draft', 'submitted')`;
}
