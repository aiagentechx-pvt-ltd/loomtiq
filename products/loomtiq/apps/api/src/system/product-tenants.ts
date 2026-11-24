import { withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import { countUsers } from '@loomtiq/access';

/**
 * The organisations IAM holds that are this product's tenants: the ones with at least one loomtiq
 * user. IAM serves other loomtiq products too, and its organisation list is all of them. The
 * product tables are row-level secured, so this asks one tenant at a time, each as itself, as the
 * exit consumer does; no table lists tenants across the board.
 *
 * A tenant that has not signed anyone in yet is not listed, and its sign-in events wait at IAM (for
 * up to 30 days) until its first user exists.
 */
export function productTenants(
  db: AppDatabase,
  actorId: string,
  organisations: () => Promise<readonly string[]>,
): () => Promise<string[]> {
  return async () => {
    const tenants: string[] = [];
    for (const tenantId of await organisations()) {
      const users = await withTenantTransaction(
        db,
        { tenantId, userId: actorId, branchIds: [], companyIds: [] },
        (tx) => countUsers(tx),
      );
      if (users > 0) {
        tenants.push(tenantId);
      }
    }
    return tenants;
  };
}
