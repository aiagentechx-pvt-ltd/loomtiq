import type { inventoryEventNames, StatusChangedEvent, StockMovedEvent } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { GoodsReceiptOfEvent } from '../domain/goods-receipt-lines';
import type { MasterIds } from '../domain/master-ids';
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
  /** Inventory: these events, in no set order. One that is unknown or of another branch is left out. */
  readonly outboxEventsById: (
    tx: AppDatabase,
    eventIds: readonly string[],
  ) => Promise<readonly OutboxEvent[]>;
  /** Master data, inventory and org: the codes of the ids, and of the branch. An id without a code is left out. */
  readonly masters: (
    tx: AppDatabase,
    wanted: MasterIds & { readonly branchId: string },
  ) => Promise<MasterCodes>;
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

/** What the routes need. Only the host's worker reads goods receipts, as its own system caller. */
export type IntegrationHttpPorts = Omit<IntegrationPorts, 'goodsReceipts'>;
