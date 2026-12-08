import {
  inventoryCommandErrors,
  purchaseOrderListQuerySchema,
  purchaseOrderPageSchema,
  type PurchaseOrderPage,
} from '@loomtiq/contracts';
import { findOrderListStats, pagePurchaseOrders } from '../infra/read-queries';
import { invalid } from './errors';
import {
  decodeCursor,
  encodeCursor,
  named,
  parseQuery,
  readInScope,
  type PurchasingReadCaller,
} from './read-support';

/** Purchase orders in the caller's scope, with receipt progress for the page in one query. */
export async function readPurchaseOrders(
  caller: PurchasingReadCaller,
  query: unknown,
): Promise<PurchaseOrderPage> {
  const parsed = parseQuery(purchaseOrderListQuerySchema, query);
  if (parsed.receiptProgress !== undefined) {
    throw invalid('receiptProgress', inventoryCommandErrors.notSupportedYet.message);
  }
  const afterId = decodeCursor(parsed.pageToken);
  return readInScope(caller, async (tx) => {
    const found = await pagePurchaseOrders(tx, {
      search: parsed.search,
      supplierId: parsed.supplierId,
      status: parsed.status,
      afterId,
      limit: parsed.pageSize + 1,
    });
    const orders = found.slice(0, parsed.pageSize);
    const ids = orders.map((order) => order.id);
    const stats = await findOrderListStats(tx, ids);
    const suppliers = await caller.ports.lookupSuppliers(
      tx,
      orders.map((order) => order.supplierId),
    );
    return purchaseOrderPageSchema.parse({
      rows: orders.map((order) => {
        const orderStats = stats.get(order.id) ?? {
          lineCount: 0,
          receiptProgress: 'not_received' as const,
        };
        return {
          id: order.id,
          number: order.number,
          revision: order.revision,
          version: order.version,
          supplier: named(suppliers, order.supplierId),
          orderDate: order.orderDate,
          status: order.status,
          receiptProgress: orderStats.receiptProgress,
          lineCount: orderStats.lineCount,
          source: order.sourceExternalId
            ? { systemKey: order.sourceSystemKey, externalId: order.sourceExternalId }
            : null,
        };
      }),
      nextPageToken: found.length > parsed.pageSize ? encodeCursor(orders.at(-1)?.id ?? '') : null,
    });
  });
}
