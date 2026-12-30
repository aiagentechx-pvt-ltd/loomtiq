import { z } from 'zod';
import {
  qualityTrendSchema,
  supplierQualityPaths,
  supplierQualitySchema,
} from '@loomtiq/contracts';
import type { SupplierQualityApi } from './supplier-quality-api';

const supplierQualityAnswer = z.object({ ['data']: supplierQualitySchema });
const qualityTrendAnswer = z.object({ ['data']: qualityTrendSchema });

/** Browser client for the supplier quality routes. The shell proxies `/v1` to the api. */
export function httpSupplierQualityApi(fetchImpl: typeof fetch = fetch): SupplierQualityApi {
  async function read(url: string, failure: string): Promise<unknown> {
    const response = await fetchImpl(url, { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(failure);
    }
    return response.json();
  }
  return {
    supplierQuality: async ({ months }) => {
      const answer = await read(
        `${supplierQualityPaths.suppliers}?months=${months}`,
        'The quality of the suppliers could not be loaded.',
      );
      return supplierQualityAnswer.parse(answer).data;
    },
    qualityTrend: async ({ months, supplierId }) => {
      const params = new URLSearchParams({ months: String(months) });
      if (supplierId !== undefined) {
        params.set('supplierId', supplierId);
      }
      const answer = await read(
        `${supplierQualityPaths.trend}?${params.toString()}`,
        'The weekly quality could not be loaded.',
      );
      return qualityTrendAnswer.parse(answer).data;
    },
  };
}
