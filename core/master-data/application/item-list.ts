import { permissionKey } from '@loomtiq/auth';
import {
  itemListPageSchema,
  itemListQuerySchema,
  type ItemDetail,
  type ItemListPage,
  type ItemListQuery,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import type { ItemDefinitionTopics } from '../domain/pack';
import { itemView } from '../domain/permissions';
import { countItemsByStatus, pageItemsByCode } from '../infra/item-list-queries';
import { findVariantsByItemIds, type ItemRecord } from '../infra/item-repository';
import { readCurrentValues } from './current-values';
import {
  assertCorporate,
  assertGranted,
  parseQuery,
  readInTenant,
  UUID,
  type MasterDataCaller,
} from './deps';
import { findMissingAttributes } from './item-class';
import { readItemDetails } from './lookups';
import { toItemData } from './map';

const VIEW = permissionKey(itemView);

/** Who is reading items on the item screens, with the pack's attributes and classes. */
export interface ItemReader extends MasterDataCaller {
  readonly definitions: ItemDefinitionTopics;
}

/** One page of the item list. The number of queries does not grow with the page. */
export async function readItemList(reader: ItemReader, query: unknown): Promise<ItemListPage> {
  assertMayView(reader);
  const filter = parseQuery(itemListQuerySchema, query);
  return readInTenant(reader, async (tx) => {
    const found = await findPage(tx, reader.definitions, filter);
    const page = found.slice(0, filter.pageSize);
    return itemListPageSchema.parse({
      rows: await toListRows(tx, reader.definitions, page),
      nextAfterCode: found.length > page.length ? page.at(-1)?.code : null,
      counts: await countItemsByStatus(tx, filter),
    });
  });
}

export async function readItemDetail(reader: ItemReader, id: string): Promise<ItemDetail> {
  assertMayView(reader);
  const [detail] = UUID.test(id)
    ? await readInTenant(reader, (tx) => readItemDetails(tx, [id]))
    : [];
  if (!detail) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return detail;
}

function assertMayView(reader: ItemReader): void {
  assertCorporate(reader.auth, VIEW);
  assertGranted(reader.granted, VIEW);
}

/** The page and one item more, which tells whether another page follows. */
function findPage(
  tx: AppDatabase,
  definitions: ItemDefinitionTopics,
  { status, incomplete, pageSize, ...filter }: ItemListQuery,
): Promise<ItemRecord[]> {
  return pageItemsByCode(tx, {
    ...filter,
    ...(status === 'all' ? {} : { active: status === 'active' }),
    ...(incomplete ? { incompleteBy: definitions } : {}),
    limit: pageSize + 1,
  });
}

async function toListRows(
  tx: AppDatabase,
  definitions: ItemDefinitionTopics,
  items: readonly ItemRecord[],
) {
  const itemIds = items.map((item) => item.id);
  const variants = await findVariantsByItemIds(tx, itemIds);
  const valuesOf = await readCurrentValues(tx, itemIds);
  return items.map((item) => {
    const missing = findMissingAttributes(definitions, item, { variants, valuesOf });
    return {
      ...toItemData(item),
      attributes: valuesOf(item.id),
      missingAttributes: [...new Set(missing.map(({ attributeCode }) => attributeCode))],
    };
  });
}
