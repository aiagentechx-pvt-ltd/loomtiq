import {
  openStockCountResultSchema,
  postStockCountResultSchema,
  recordCountedQuantitiesResultSchema,
  stockCountChangeResultSchema,
  stockCountPageSchema,
  stockCountPaths,
  stockCountReviewSchema,
  stockCountSheetSchema,
} from '@loomtiq/contracts';
import { postCommand } from './http-inventory-command-api';
import { queryString, readData, send } from './http-inventory-read-api';
import type { StockCountApi } from './stock-count-api';

function withCountId(path: string, stockCountId: string): string {
  return path.replace('{stockCountId}', encodeURIComponent(stockCountId));
}

/** Browser client for the stock count routes. The shell proxies `/v1` to the api. */
export function httpStockCountApi(fetchImpl: typeof fetch = fetch): StockCountApi {
  const post = <Result>(path: string, command: unknown, parse: (value: unknown) => Result) =>
    postCommand({ fetchImpl, path, command, parse });

  return {
    async counts(query) {
      const response = await send(fetchImpl, `${stockCountPaths.counts}?${queryString(query)}`);
      if (!response.ok) {
        throw new Error('Stock counts could not be loaded.');
      }
      return stockCountPageSchema.parse(await readData(response));
    },
    async sheet(stockCountId) {
      const response = await send(fetchImpl, withCountId(stockCountPaths.sheet, stockCountId));
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`The count sheet of stock count ${stockCountId} could not be loaded.`);
      }
      return stockCountSheetSchema.parse(await readData(response));
    },
    async review(stockCountId) {
      const response = await send(fetchImpl, withCountId(stockCountPaths.review, stockCountId));
      if (!response.ok) {
        throw new Error(`The review of stock count ${stockCountId} could not be loaded.`);
      }
      return stockCountReviewSchema.parse(await readData(response));
    },
    open: (command) =>
      post(stockCountPaths.counts, command, (value) => openStockCountResultSchema.parse(value)),
    record: (command) =>
      post(stockCountPaths.record, command, (value) =>
        recordCountedQuantitiesResultSchema.parse(value),
      ),
    finish: (command) =>
      post(stockCountPaths.finish, command, (value) => stockCountChangeResultSchema.parse(value)),
    post: (command) =>
      post(stockCountPaths.post, command, (value) => postStockCountResultSchema.parse(value)),
    cancel: (command) =>
      post(stockCountPaths.cancel, command, (value) => stockCountChangeResultSchema.parse(value)),
  };
}
