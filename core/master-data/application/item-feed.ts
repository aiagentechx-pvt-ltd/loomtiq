import { permissionKey } from '@loomtiq/auth';
import {
  itemFeedPageSchema,
  itemFeedQuerySchema,
  itemVariantFeedPageSchema,
  type ItemFeedPage,
  type ItemVariantFeedPage,
} from '@loomtiq/contracts';
import { itemView } from '../domain/permissions';
import { pageItems, pageVariants } from '../infra/item-repository';
import {
  assertCorporate,
  assertGranted,
  parseQuery,
  readInTenant,
  type MasterDataCaller,
} from './deps';
import { toItemData, toVariantData } from './map';

const VIEW = permissionKey(itemView);

export async function readItemFeed(
  caller: MasterDataCaller,
  query: unknown,
): Promise<ItemFeedPage> {
  assertCorporate(caller.auth, VIEW);
  assertGranted(caller.granted, VIEW);
  const parsed = parseQuery(itemFeedQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    const rows = await pageItems(tx, {
      pageSize: parsed.pageSize,
      ...(parsed.afterId ? { afterId: parsed.afterId } : {}),
    });
    return itemFeedPageSchema.parse({
      rows: rows.map(toItemData),
      nextAfterId: rows.length === parsed.pageSize ? (rows.at(-1)?.id ?? null) : null,
    });
  });
}

export async function readItemVariantFeed(
  caller: MasterDataCaller,
  query: unknown,
): Promise<ItemVariantFeedPage> {
  assertCorporate(caller.auth, VIEW);
  assertGranted(caller.granted, VIEW);
  const parsed = parseQuery(itemFeedQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    const rows = await pageVariants(tx, {
      pageSize: parsed.pageSize,
      ...(parsed.afterId ? { afterId: parsed.afterId } : {}),
    });
    return itemVariantFeedPageSchema.parse({
      rows: rows.map(toVariantData),
      nextAfterId: rows.length === parsed.pageSize ? (rows.at(-1)?.id ?? null) : null,
    });
  });
}
