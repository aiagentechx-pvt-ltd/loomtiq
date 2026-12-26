import { uuidv7 } from '@loomtiq/db';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { database, home } from './command-fixture';
import { insertSupplierUserRow } from './party-scope.sql-escape';

/** A signed-in user of the supplier: an access row carrying it, and a session with the branches of `likeUser`. */
export async function userOfSupplier(
  supplierId: string,
  likeUser: SeededUser = home().user,
): Promise<SeededUser> {
  const { tenant, user } = home();
  const userId = uuidv7();
  await asUser(database, user, (tx) =>
    insertSupplierUserRow(tx, { tenantId: tenant.id, userId, supplierId }),
  );
  // The email mirrors the display name insertSupplierUserRow seeds for the user.
  return { ...likeUser, id: userId, email: 'SUP-0001.asha' };
}
