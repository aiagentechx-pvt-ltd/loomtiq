import type { z } from 'zod';
import {
  countAccuracySchema,
  countMeasuresSchema,
  idleStockSchema,
  inventoryMeasurePaths,
  stockAgeSchema,
  stockHealthPaths,
  stockMeasuresSchema,
  zoneFillSchema,
} from '@loomtiq/contracts';
import { queryString, readData, send } from './http-inventory-read-api';
import type { InventoryMeasuresApi } from './measures-api';

/** Browser client for the measure routes. The shell proxies `/v1` to the api. */
export function httpInventoryMeasuresApi(fetchImpl: typeof fetch = fetch): InventoryMeasuresApi {
  async function read<Measures>(
    url: string,
    schema: z.ZodType<Measures>,
    failure: string,
  ): Promise<Measures> {
    const response = await send(fetchImpl, url);
    if (!response.ok) {
      throw new Error(failure);
    }
    return schema.parse(await readData(response));
  }
  return {
    stockMeasures: () =>
      read(
        inventoryMeasurePaths.stockMeasures,
        stockMeasuresSchema,
        'The stock measures could not be loaded.',
      ),
    countMeasures: (query) =>
      read(
        `${inventoryMeasurePaths.countMeasures}?${queryString(query)}`,
        countMeasuresSchema,
        'The count measures could not be loaded.',
      ),
    stockAge: () =>
      read(stockHealthPaths.stockAge, stockAgeSchema, 'The stock ages could not be loaded.'),
    idleStock: (query) =>
      read(
        `${stockHealthPaths.idleStock}?${queryString(query)}`,
        idleStockSchema,
        'The idle stock could not be loaded.',
      ),
    zoneFill: () =>
      read(
        stockHealthPaths.zoneFill,
        zoneFillSchema,
        'The space of the zones could not be loaded.',
      ),
    countAccuracy: () =>
      read(
        stockHealthPaths.countAccuracy,
        countAccuracySchema,
        'The count accuracy could not be loaded.',
      ),
  };
}
