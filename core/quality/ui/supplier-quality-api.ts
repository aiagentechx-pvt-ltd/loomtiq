import type {
  QualityTrend,
  QualityTrendQuery,
  SupplierQuality,
  SupplierQualityQuery,
} from '@loomtiq/contracts';

/** The supplier quality page talks to this port. A failed read throws. */
export interface SupplierQualityApi {
  supplierQuality(query: SupplierQualityQuery): Promise<SupplierQuality>;
  qualityTrend(query: QualityTrendQuery): Promise<QualityTrend>;
}
