import type {
  CountAccuracy,
  CountMeasures,
  IdleStock,
  IdleStockQuery,
  ReportPeriodQuery,
  StockAge,
  StockMeasures,
  ZoneFill,
} from '@loomtiq/contracts';

/** The server refused the days without a movement: the pack offers others, or it is no number of days. */
export class IdleDaysRefusedError extends Error {
  constructor(days: number) {
    super(`Idle stock is not offered for ${days} days.`);
    this.name = 'IdleDaysRefusedError';
  }
}

/** The dashboard and the stock health page talk to this port. The HTTP client and the sample store both fit. */
export interface InventoryMeasuresApi {
  stockMeasures(): Promise<StockMeasures>;
  countMeasures(query: ReportPeriodQuery): Promise<CountMeasures>;
  stockAge(): Promise<StockAge>;
  /** Fails with `IdleDaysRefusedError` when the server does not take the days. */
  idleStock(query: IdleStockQuery): Promise<IdleStock>;
  zoneFill(): Promise<ZoneFill>;
  countAccuracy(): Promise<CountAccuracy>;
}
