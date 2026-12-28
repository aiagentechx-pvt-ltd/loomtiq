import { sql, type SQL } from 'drizzle-orm';
import { inventoryReadLimits, type expectedReceiptStatuses } from '@loomtiq/contracts';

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

/** The statuses in which an expected receipt keeps its supplier document's number: only a void frees it. */
export const liveReceiptStatuses = [
  'draft',
  'submitted',
  'received',
] as const satisfies readonly (typeof expectedReceiptStatuses)[number][];

/** Partial unique index: one live expected receipt per supplier document. */
export function liveSupplierDocumentWhere(supplierDocumentRef: SQL, status: SQL): SQL {
  return sql`${supplierDocumentRef} is not null and ${checkInList(status, liveReceiptStatuses)}`;
}
