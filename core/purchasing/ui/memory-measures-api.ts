import type { ArrivalPackages, ReceivingMeasures, ReportPeriod } from '@loomtiq/contracts';
import type { PurchasingMeasuresApi } from './measures-api';

/** Gives the figures it was made with. */
export class MemoryPurchasingMeasuresApi implements PurchasingMeasuresApi {
  constructor(
    private readonly byPeriod: Readonly<Record<ReportPeriod, ReceivingMeasures>>,
    private readonly packages: ArrivalPackages,
  ) {}

  receivingMeasures: PurchasingMeasuresApi['receivingMeasures'] = (period) =>
    Promise.resolve(this.byPeriod[period]);

  arrivalPackages: PurchasingMeasuresApi['arrivalPackages'] = () => Promise.resolve(this.packages);
}
