import {
  itemDefinitionsSchema,
  itemDetailSchema,
  itemListPageSchema,
  itemSchema,
} from '@loomtiq/contracts';
import { readCommandRefusal, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import type { ItemApi, ItemListRequest, ItemWriteResult } from './item-api';

const ITEMS = '/master-data/items';
const ITEM = `${ITEMS}/{id}`;
const DEFINITIONS = '/master-data/item-definitions';
const NOT_FOUND = 404;

/** Browser client. The shell proxies `/master-data` to the api. */
export function httpItemApi(fetchImpl: typeof fetch = fetch): ItemApi {
  async function read(path: string): Promise<unknown> {
    return successData(path, await fetchImpl(path, { credentials: 'same-origin' }));
  }

  async function send(
    method: 'POST' | 'PATCH',
    path: string,
    input: object,
  ): Promise<ItemWriteResult> {
    const response = await fetchImpl(path, {
      method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      return { ok: false, failure: await readCommandRefusal(response) };
    }
    const item = itemSchema.parse(await readWriteSuccessData(response));
    return { ok: true, item };
  }

  return {
    async definitions() {
      return itemDefinitionsSchema.parse(await read(DEFINITIONS));
    },
    async list(request) {
      return itemListPageSchema.parse(await read(`${ITEMS}?${queryOf(request)}`));
    },
    async get(itemId) {
      const path = itemPath(itemId);
      const response = await fetchImpl(path, { credentials: 'same-origin' });
      if (response.status === NOT_FOUND) {
        return null;
      }
      return itemDetailSchema.parse(await successData(path, response));
    },
    create: (input) => send('POST', ITEMS, input),
    update: (itemId, input) => send('PATCH', itemPath(itemId), input),
  };
}

async function successData(path: string, response: Response): Promise<unknown> {
  if (!response.ok) {
    throw new Error(`GET ${path} answered ${String(response.status)}`);
  }
  return readWriteSuccessData(response);
}

function itemPath(itemId: string): string {
  return withPathId(ITEM, '{id}', itemId);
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
