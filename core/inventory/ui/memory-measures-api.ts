import type {
  CountAccuracy,
  CountMeasures,
  IdleStock,
  IdleStockQuery,
  StockAge,
  StockMeasures,
  ZoneFill,
} from '@loomtiq/contracts';
import type { InventoryMeasuresApi } from './measures-api';
import { stockHealthSample, type StockHealthSample } from './stock-health-sample';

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
    private readonly health: StockHealthSample = stockHealthSample,
  ) {}

  stockMeasures(): Promise<StockMeasures> {
    return Promise.resolve(this.stock);
  }

  /** The same figures for every period. */
  countMeasures(): Promise<CountMeasures> {
    return Promise.resolve(this.counts);
  }

  stockAge(): Promise<StockAge> {
    return Promise.resolve(this.health.stockAge);
  }

  /** The lines that waited for the days asked; the two totals stay those of the sample. */
  idleStock(query: IdleStockQuery): Promise<IdleStock> {
    const { idleStock } = this.health;
    const days = query.days ?? idleStock.days;
    const lines = idleStock.lines.filter(({ idleDays }) => days === null || idleDays >= days);
    return Promise.resolve({ ...idleStock, days, lines });
  }

  zoneFill(): Promise<ZoneFill> {
    return Promise.resolve(this.health.zoneFill);
  }

  countAccuracy(): Promise<CountAccuracy> {
    return Promise.resolve(this.health.countAccuracy);
  }
}
