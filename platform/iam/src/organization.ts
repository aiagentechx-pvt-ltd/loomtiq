import type { IamDatabase } from './db.js';
import { organization } from './schema.js';

/**
 * The id of every organisation. An organisation is a customer, and its id is the
 * tenant id the product uses. A server job that works across customers starts here,
 * because the product tables show it nothing until a tenant is set.
 */
export async function listOrganizationIds(db: IamDatabase): Promise<string[]> {
  const rows = await db.select({ id: organization.id }).from(organization);
  return rows.map((row) => row.id);
}
