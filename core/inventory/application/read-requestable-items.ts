import {
  requestableItemPageSchema,
  requestableItemQuerySchema,
  type RequestableItemPage,
} from '@loomtiq/contracts';
import { decodeItemCursor, encodeItemCursor } from '../domain/page-cursor';
import { pageRequestableItems } from '../infra/requestable-item-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

/** One page of the active items a material request may ask for, with each base unit code. */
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
    const last = page[page.length - 1];
    return requestableItemPageSchema.parse({
      rows: page.map((row) => {
        const baseUnit = codes.get(row.baseUnitId);
        if (baseUnit === undefined) {
          throw new Error(`Item ${row.code} has base unit ${row.baseUnitId} with no unit code.`);
        }
        return { itemId: row.id, code: row.code, name: row.name, baseUnit };
      }),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined
          ? encodeItemCursor({ code: last.code, itemId: last.id })
          : null,
    });
  });
}
