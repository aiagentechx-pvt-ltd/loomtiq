import { and, eq } from 'drizzle-orm';
import { balance, itemCopy, location, stockKey } from './schema';

/** How a stock key finds its balances, its item and its place, each by primary key. */
export const balancesOfStockKey = and(
  eq(balance.tenantId, stockKey.tenantId),
  eq(balance.stockKeyId, stockKey.id),
);

export const itemOfStockKey = and(
  eq(itemCopy.tenantId, stockKey.tenantId),
  eq(itemCopy.id, stockKey.itemId),
);

export const placeOfStockKey = and(
  eq(location.tenantId, stockKey.tenantId),
  eq(location.id, stockKey.locationId),
);
