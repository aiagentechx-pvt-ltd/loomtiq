import type { CountMeasures, ReportPeriodQuery, StockMeasures } from '@loomtiq/contracts';

/** The dashboard talks to this port. The HTTP client and the sample store both fit. */
export interface InventoryMeasuresApi {
  stockMeasures(): Promise<StockMeasures>;
  countMeasures(query: ReportPeriodQuery): Promise<CountMeasures>;
}
