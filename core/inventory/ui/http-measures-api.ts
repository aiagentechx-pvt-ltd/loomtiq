import {
  countMeasuresSchema,
  inventoryMeasurePaths,
  stockMeasuresSchema,
} from '@loomtiq/contracts';
import { queryString, readData, send } from './http-inventory-read-api';
import type { InventoryMeasuresApi } from './measures-api';

/** Browser client for the measure routes. The shell proxies `/v1` to the api. */
export function httpInventoryMeasuresApi(fetchImpl: typeof fetch = fetch): InventoryMeasuresApi {
  return {
    async stockMeasures() {
      const response = await send(fetchImpl, inventoryMeasurePaths.stockMeasures);
      if (!response.ok) {
        throw new Error('The stock measures could not be loaded.');
      }
      return stockMeasuresSchema.parse(await readData(response));
    },
    async countMeasures(query) {
      const response = await send(
        fetchImpl,
        `${inventoryMeasurePaths.countMeasures}?${queryString(query)}`,
      );
      if (!response.ok) {
        throw new Error('The count measures could not be loaded.');
      }
      return countMeasuresSchema.parse(await readData(response));
    },
  };
}
