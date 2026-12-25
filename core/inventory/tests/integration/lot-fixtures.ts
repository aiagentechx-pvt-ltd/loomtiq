import { eq } from 'drizzle-orm';
import { asUser, type TestDatabase } from '@loomtiq/testing';
import { lot } from '../../infra/schema';
import { clerk } from './inventory-fixtures';

/** The id of the tenant's one stored lot with this code. */
export async function lotIdByCode(database: TestDatabase, code: string): Promise<string> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select({ id: lot.id }).from(lot).where(eq(lot.code, code)),
  );
  const [stored] = rows;
  if (stored === undefined || rows.length > 1) {
    throw new Error(`Expected one lot ${code}, found ${rows.length}.`);
  }
  return stored.id;
}
