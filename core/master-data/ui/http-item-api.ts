import { itemDefinitionsSchema, itemListPageSchema } from '@loomtiq/contracts';
import { readWriteSuccessData } from '@loomtiq/write/envelope';
import type { ItemApi, ItemListRequest } from './item-api';

const ITEMS = '/master-data/items';
const DEFINITIONS = '/master-data/item-definitions';

/** Browser client. The shell proxies `/master-data` to the api. */
export function httpItemApi(fetchImpl: typeof fetch = fetch): ItemApi {
  async function read(path: string): Promise<unknown> {
    const response = await fetchImpl(path, { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`GET ${path} answered ${String(response.status)}`);
    }
    return readWriteSuccessData(response);
  }

  return {
    async definitions() {
      return itemDefinitionsSchema.parse(await read(DEFINITIONS));
    },
    async list(request) {
      return itemListPageSchema.parse(await read(`${ITEMS}?${queryOf(request)}`));
    },
  };
}

/** The server refuses an empty value, so a filter that is not set is left out. */
function queryOf(request: ItemListRequest): string {
  const search = request.search.trim();
  return new URLSearchParams({
    status: request.status,
    pageSize: String(request.pageSize),
    ...(search === '' ? {} : { search }),
    ...(request.itemClass === null ? {} : { itemClass: request.itemClass }),
    ...(request.incomplete ? { incomplete: 'true' } : {}),
    ...(request.afterCode === null ? {} : { afterCode: request.afterCode }),
  }).toString();
}
