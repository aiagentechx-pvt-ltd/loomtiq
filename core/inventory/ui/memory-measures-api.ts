import type { CountMeasures, StockMeasures } from '@loomtiq/contracts';
import type { InventoryMeasuresApi } from './measures-api';

const sampleStockMeasures: StockMeasures = {
  stockLines: 1240,
  heldStockLines: 31,
  packagesInInspection: 18,
  packagesAwaitingPutAway: 42,
};

const sampleCountMeasures: CountMeasures = {
  accuracy: {
    current: { matchedLines: 1176, countedLines: 1200 },
    previous: { matchedLines: 940, countedLines: 980 },
  },
};

/** In-memory measures for stories and tests. */
export class MemoryInventoryMeasuresApi implements InventoryMeasuresApi {
  constructor(
    private readonly stock: StockMeasures = sampleStockMeasures,
    private readonly counts: CountMeasures = sampleCountMeasures,
  ) {}

  stockMeasures(): Promise<StockMeasures> {
    return Promise.resolve(this.stock);
  }

  /** The same figures for every period. */
  countMeasures(): Promise<CountMeasures> {
    return Promise.resolve(this.counts);
  }
}
