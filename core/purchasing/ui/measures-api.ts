import type { ArrivalPackages, ReceivingMeasures, ReportPeriod } from '@loomtiq/contracts';

/** A port of its own: screens that read the board do not need the figures. */
export interface PurchasingMeasuresApi {
  receivingMeasures(period: ReportPeriod): Promise<ReceivingMeasures>;
  arrivalPackages(): Promise<ArrivalPackages>;
}
