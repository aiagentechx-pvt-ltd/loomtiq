import type {
  LedgerPage,
  LedgerQuery,
  StockLine,
  StockPage,
  StockQuery,
  StockStateLabels,
} from '@loomtiq/contracts';

export interface InventoryReadApi {
  stockStateLabels(): Promise<StockStateLabels>;
  stock(query: StockQuery): Promise<StockPage>;
  /** Resolves to null when no line has this key. */
  stockLine(stockKeyId: string): Promise<StockLine | null>;
  ledger(query: LedgerQuery): Promise<LedgerPage>;
}
