import {
  arrivalPackagesSchema,
  purchasingMeasurePaths,
  receivingMeasuresSchema,
} from '@loomtiq/contracts';
import { readWriteSuccessData } from '@loomtiq/write/envelope';
import type { PurchasingMeasuresApi } from './measures-api';

/** Browser client for purchasing's figures. The shell proxies `/v1` to the api. */
export function httpPurchasingMeasuresApi(fetchImpl: typeof fetch = fetch): PurchasingMeasuresApi {
  return {
    async receivingMeasures(period) {
      const query = new URLSearchParams({ period });
      const response = await fetchImpl(`${purchasingMeasurePaths.receiving}?${query.toString()}`, {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error(`The receiving measures of ${period} could not be loaded.`);
      }
      return receivingMeasuresSchema.parse(await readWriteSuccessData(response));
    },
    async arrivalPackages() {
      const response = await fetchImpl(purchasingMeasurePaths.arrivalPackages, {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error('The packages on their way could not be loaded.');
      }
      return arrivalPackagesSchema.parse(await readWriteSuccessData(response));
    },
  };
}
