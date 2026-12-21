import {
  inventoryReadLimits,
  requestableItemPageSchema,
  requestableItemQuerySchema,
  type RequestableItemPage,
} from '@loomtiq/contracts';
import { decodeItemCursor, encodeItemCursor } from '../domain/page-cursor';
import {
  activeVariantsOfItems,
  pageRequestableItems,
  type RequestableVariantRow,
} from '../infra/requestable-item-queries';
import { findTrackingDimensionsForItems } from '../infra/tracking-policy-repository';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

function groupByItem(rows: readonly RequestableVariantRow[]) {
  const byItem = new Map<string, RequestableVariantRow[]>();
  for (const row of rows) {
    const itemRows = byItem.get(row.itemId) ?? [];
    itemRows.push(row);
    byItem.set(row.itemId, itemRows);
  }
  return byItem;
}

/**
 * One page of the active items a material request may ask for, with each base unit code, its
 * active variants and whether it is kept in handling units. An item with more variants than
 * `inventoryReadLimits.pageSizeMax` comes without `variants`, never with a cut list.
 */
export async function readRequestableItems(
  reader: InventoryReader,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  query: unknown,
): Promise<RequestableItemPage> {
  const parsed = parseQuery(requestableItemQuerySchema, query);
  const after = decodeItemCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const found = await pageRequestableItems(tx, {
      search: parsed.search,
      after,
      limit: parsed.pageSize + 1,
    });
    const page = found.slice(0, parsed.pageSize);
    const codes = await ports.unitCodes(tx, [...new Set(page.map((row) => row.baseUnitId))]);
    const itemIds = page.map((row) => row.id);
    const variants = groupByItem(await activeVariantsOfItems(tx, itemIds));
    const tracking = await findTrackingDimensionsForItems(tx, itemIds);
    const last = page[page.length - 1];
    return requestableItemPageSchema.parse({
      rows: page.map((row) => {
        const baseUnit = codes.get(row.baseUnitId);
        if (baseUnit === undefined) {
          throw new Error(`Item ${row.code} has base unit ${row.baseUnitId} with no unit code.`);
        }
        const itemVariants = variants.get(row.id) ?? [];
        const isListable = itemVariants.length <= inventoryReadLimits.pageSizeMax;
        return {
          itemId: row.id,
          code: row.code,
          name: row.name,
          baseUnit,
          ...(isListable && {
            variants: itemVariants.map(({ id, code, label }) => ({ id, code, label })),
          }),
          handlingUnitTracked: tracking.get(row.id)?.handlingUnitTracked ?? false,
        };
      }),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined
          ? encodeItemCursor({ code: last.code, itemId: last.id })
          : null,
    });
  });
}
