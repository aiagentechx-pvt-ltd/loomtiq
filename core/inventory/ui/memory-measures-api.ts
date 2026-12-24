import type { StockMeasures } from '@loomtiq/contracts';
import type { InventoryMeasuresApi } from './measures-api';

const sampleStockMeasures: StockMeasures = {
  stockLines: 1240,
  heldStockLines: 31,
  packagesInInspection: 18,
  packagesAwaitingPutAway: 42,
};

/** In-memory measures for stories and tests. */
export class MemoryInventoryMeasuresApi implements InventoryMeasuresApi {
  constructor(private readonly measures: StockMeasures = sampleStockMeasures) {}

  stockMeasures(): Promise<StockMeasures> {
    return Promise.resolve(this.measures);
  }
}
