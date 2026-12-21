import type { AppDatabase } from '@loomtiq/db';
import { findUser } from '../infra/repository';
import { fieldError, notFound } from './admin';

/** The floor sign-in credential that is being issued, named in the refusal. */
export type FloorCredential = 'badge' | 'PIN';

/**
 * The person must be an active staff user of the caller's tenant: row-level security hides every
 * other tenant, and floor credentials are not for suppliers.
 */
export async function requireStaffPerson(
  tx: AppDatabase,
  personId: string,
  credential: FloorCredential,
): Promise<void> {
  const person = await findUser(tx, personId);
  if (!person) {
    throw notFound();
  }
  if (!person.active) {
    throw fieldError('user', `Reactivate the user before issuing a ${credential}.`);
  }
  if (person.userKind === 'supplier') {
    throw fieldError('user', `Floor ${credential}s are for staff, not supplier users.`);
  }
}
