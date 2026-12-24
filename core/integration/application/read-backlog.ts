import type { IntegrationBacklog } from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { DAY_MS } from '../domain/day';
import { countBacklog } from '../infra/delivery-queries';
import type { IntegrationReadCaller } from './read-connections';

/** How many documents of one branch have not reached the external system, over all its connections. */
export function readBacklog(
  caller: IntegrationReadCaller,
  { branchId, now }: { readonly branchId: string; readonly now: Date },
): Promise<IntegrationBacklog> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    countBacklog(tx, { branchId, oldBefore: new Date(now.getTime() - DAY_MS) }),
  );
}
