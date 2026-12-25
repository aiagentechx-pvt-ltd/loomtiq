import {
  itemDefinitionsSchema,
  itemDetailSchema,
  itemImportCommitResultSchema,
  itemImportPreviewSchema,
  itemListPageSchema,
  itemSchema,
  itemVariantDetailSchema,
  itemVariantSchema,
} from '@loomtiq/contracts';
import { readCommandRefusal, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import { z, type ZodType } from 'zod';
import type { ItemApi, ItemImportFile, ItemListRequest, WriteResult } from './item-api';

const ITEMS = '/master-data/items';
const ITEM = `${ITEMS}/{id}`;
const DEFINITIONS = '/master-data/item-definitions';
const IMPORT = `${ITEMS}/import`;
const NOT_FOUND = 404;

/** Browser client. The shell proxies `/master-data` to the api. */
export function httpItemApi(fetchImpl: typeof fetch = fetch): ItemApi {
  async function read(path: string): Promise<unknown> {
    return successData(path, await fetchImpl(path, { credentials: 'same-origin' }));
  }

  async function send<Saved>(
    { method, path, schema }: { method: 'POST' | 'PATCH'; path: string; schema: ZodType<Saved> },
    input: object,
  ): Promise<WriteResult<Saved>> {
    const response = await fetchImpl(path, {
      method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return resultOf(response, schema);
  }

  async function upload<Saved>(
    path: string,
    { file, ...payload }: ItemImportFile,
    schema: ZodType<Saved>,
  ): Promise<WriteResult<Saved>> {
    const body = new FormData();
    body.append('payload', JSON.stringify(payload));
    body.append('file', file);
    // No content type: the browser writes the one of a multipart body, with its boundary.
    const response = await fetchImpl(path, { method: 'POST', credentials: 'same-origin', body });
    return resultOf(response, schema);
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
    create: (input) => send({ method: 'POST', path: ITEMS, schema: itemSchema }, input),
    update: (itemId, input) =>
      send({ method: 'PATCH', path: itemPath(itemId), schema: itemSchema }, input),
    async variants(itemId) {
      return z.array(itemVariantDetailSchema).parse(await read(variantsPath(itemId)));
    },
    createVariant: (input) =>
      send({ method: 'POST', path: variantsPath(input.itemId), schema: itemVariantSchema }, input),
    updateVariant({ itemId, variantId }, input) {
      const path = withPathId(`${variantsPath(itemId)}/{variantId}`, '{variantId}', variantId);
      return send({ method: 'PATCH', path, schema: itemVariantSchema }, input);
    },
    // The shell adds the version to calls made with `fetch`, not to a link.
    importTemplateHref: `/v1${IMPORT}/template`,
    previewImport: (file) => upload(`${IMPORT}/preview`, file, itemImportPreviewSchema),
    commitImport: (command) => upload(IMPORT, command, itemImportCommitResultSchema),
  };
}

async function resultOf<Saved>(
  response: Response,
  schema: ZodType<Saved>,
): Promise<WriteResult<Saved>> {
  if (!response.ok) {
    return { ok: false, failure: await readCommandRefusal(response) };
  }
  return { ok: true, record: schema.parse(await readWriteSuccessData(response)) };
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

function variantsPath(itemId: string): string {
  return `${itemPath(itemId)}/variants`;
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
