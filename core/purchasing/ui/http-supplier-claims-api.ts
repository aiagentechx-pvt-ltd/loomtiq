import {
  supplierClaimDetailSchema,
  supplierClaimPageSchema,
  supplierClaimPaths,
  supplierClaimResultSchema,
  type SupplierClaimListQuery,
} from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import { withPathId } from '@loomtiq/write/envelope';
import type { SupplierClaimsApi } from './supplier-claims-api';

function claimsPath(query: SupplierClaimListQuery): string {
  const { pageSize, pageToken, statuses, supplierId, purchaseOrderLineId } = query;
  const params = new URLSearchParams({ pageSize: String(pageSize) });
  if (statuses !== undefined) params.set('statuses', statuses.join(','));
  if (supplierId !== undefined) params.set('supplierId', supplierId);
  if (purchaseOrderLineId !== undefined) params.set('purchaseOrderLineId', purchaseOrderLineId);
  if (pageToken !== undefined) params.set('pageToken', pageToken);
  return `${supplierClaimPaths.claims}?${params.toString()}`;
}

function claimPath(path: string, claimId: string): string {
  return withPathId(path, '{claimId}', claimId);
}

/** Browser client for the supplier claims. The shell proxies `/v1` to the api. */
export function httpSupplierClaimsApi(fetchImpl: typeof fetch = fetch): SupplierClaimsApi {
  const http = createScreenHttp(fetchImpl);
  return {
    claims: (query) =>
      http.read(claimsPath(query), {
        schema: supplierClaimPageSchema,
        failureMessage: 'The supplier claims could not be loaded.',
      }),
    claim: (claimId) =>
      http.read(claimPath(supplierClaimPaths.claim, claimId), {
        schema: supplierClaimDetailSchema,
        failureMessage: `Supplier claim ${claimId} could not be loaded.`,
      }),
    settleClaim: (command) =>
      http.command(
        claimPath(supplierClaimPaths.settle, command.claimId),
        command,
        supplierClaimResultSchema,
      ),
    withdrawClaim: (command) =>
      http.command(
        claimPath(supplierClaimPaths.withdraw, command.claimId),
        command,
        supplierClaimResultSchema,
      ),
  };
}
