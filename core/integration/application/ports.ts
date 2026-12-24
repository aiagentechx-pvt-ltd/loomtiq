import type { inventoryEventNames, StatusChangedEvent, StockMovedEvent } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { GoodsReceiptOfEvent } from '../domain/goods-receipt-lines';
import type { MasterCodes } from '../domain/outbound-record';
import type { StockTotal } from '../domain/stock-comparison';
import type { IntegrationAdapter } from './adapter-port';

/** One stock change that inventory wrote with its posting. */
export type OutboxEvent = {
  readonly eventId: string;
  readonly branchId: string;
  /** The posted instant. */
  readonly occurredAt: Date;
} & (
  | {
      readonly eventName: typeof inventoryEventNames.stockMoved;
      readonly payload: StockMovedEvent;
    }
  | {
      readonly eventName: typeof inventoryEventNames.statusChanged;
      readonly payload: StatusChangedEvent;
    }
);

/** The ids one or more events name in a branch. */
export interface MasterIds {
  readonly branchId: string;
  readonly itemIds: readonly string[];
  readonly variantIds: readonly string[];
  readonly lotIds: readonly string[];
  readonly partyIds: readonly string[];
  readonly locationIds: readonly string[];
}

/** One unit of the unit list. Its decimals are the most a quantity in it may have. */
export interface LoomtiqUnit {
  readonly code: string;
  readonly decimals: number;
}

/**
 * The host wires each port to the module that owns the data: this module imports no peer module and
 * no adapter. Every read runs under the caller's row-level security.
 */
export interface IntegrationPorts {
  /** The adapter modules this deployment installs, each with its own key. */
  readonly adapters: readonly IntegrationAdapter[];
  /** Inventory: events posted at or after `since` in the caller's branches, oldest first. */
  readonly outboxEvents: (
    tx: AppDatabase,
    range: { readonly since: Date; readonly limit: number },
  ) => Promise<readonly OutboxEvent[]>;
  /** Master data and inventory: the codes of the ids. An id without a code is left out. */
  readonly masters: (tx: AppDatabase, ids: MasterIds) => Promise<MasterCodes>;
  /** Purchasing: confirmed goods receipts by id. One that is unknown or not confirmed is left out. */
  readonly goodsReceipts: (
    tx: AppDatabase,
    ids: readonly string[],
  ) => Promise<ReadonlyMap<string, GoodsReceiptOfEvent>>;
  /**
   * Inventory: a branch's stock by item and location. A total of zero is there only when its
   * balances changed after `zeroTotalsChangedAfter`.
   */
  readonly stockTotals: (
    tx: AppDatabase,
    filter: { readonly branchId: string; readonly zeroTotalsChangedAfter: Date },
  ) => Promise<readonly StockTotal[]>;
  /** Reference: units by the code as asked, whatever its case. A code not in the unit list is left out. */
  readonly loomtiqUnits: (
    tx: AppDatabase,
    unitCodes: readonly string[],
  ) => Promise<ReadonlyMap<string, LoomtiqUnit>>;
  /** Org: the code of each branch by its id. */
  readonly branchCodes: (
    tx: AppDatabase,
    branchIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
}
