import type { ReceivingMeasures, ReportPeriod } from '@loomtiq/contracts';
import type { PurchasingMeasuresApi } from './measures-api';

/** Gives the measures it was made with, by period. */
export class MemoryPurchasingMeasuresApi implements PurchasingMeasuresApi {
  constructor(private readonly byPeriod: Readonly<Record<ReportPeriod, ReceivingMeasures>>) {}

  receivingMeasures: PurchasingMeasuresApi['receivingMeasures'] = (period) =>
    Promise.resolve(this.byPeriod[period]);
}
