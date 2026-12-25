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

/** The dashboard and the stock health page talk to this port. The HTTP client and the sample store both fit. */
export interface InventoryMeasuresApi {
  stockMeasures(): Promise<StockMeasures>;
  countMeasures(query: ReportPeriodQuery): Promise<CountMeasures>;
  stockAge(): Promise<StockAge>;
  idleStock(query: IdleStockQuery): Promise<IdleStock>;
  zoneFill(): Promise<ZoneFill>;
  countAccuracy(): Promise<CountAccuracy>;
}
