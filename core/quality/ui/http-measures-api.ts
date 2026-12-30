import {
  qualityTrendSchema,
  supplierQualityPaths,
  supplierQualitySchema,
} from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import type { SupplierQualityApi } from './supplier-quality-api';

/** Browser client for the supplier quality routes. The shell proxies `/v1` to the api. */
export function httpSupplierQualityApi(fetchImpl: typeof fetch = fetch): SupplierQualityApi {
  const http = createScreenHttp(fetchImpl);
  return {
    supplierQuality: ({ months }) =>
      http.read(`${supplierQualityPaths.suppliers}?months=${months}`, {
        schema: supplierQualitySchema,
        failureMessage: 'The quality of the suppliers could not be loaded.',
      }),
    qualityTrend: ({ months, supplierId }) => {
      const params = new URLSearchParams({ months: String(months) });
      if (supplierId !== undefined) {
        params.set('supplierId', supplierId);
      }
      return http.read(`${supplierQualityPaths.trend}?${params.toString()}`, {
        schema: qualityTrendSchema,
        failureMessage: 'The weekly quality could not be loaded.',
      });
    },
  };
}
