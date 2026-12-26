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
import { IdleDaysRefusedError, type InventoryMeasuresApi } from './measures-api';

const BAD_REQUEST = 400;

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
    idleStock: async (query) => {
      const response = await send(fetchImpl, `${stockHealthPaths.idleStock}?${queryString(query)}`);
      // The days are all that this read asks for, so they are what a bad request is about.
      if (response.status === BAD_REQUEST && query.days !== undefined) {
        throw new IdleDaysRefusedError(query.days);
      }
      if (!response.ok) {
        throw new Error('The idle stock could not be loaded.');
      }
      return idleStockSchema.parse(await readData(response));
    },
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
