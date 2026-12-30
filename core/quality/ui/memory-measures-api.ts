import type {
  QualityTrend,
  QualityTrendQuery,
  SupplierQuality,
  SupplierQualityQuery,
} from '@loomtiq/contracts';
import type { SupplierQualityApi } from './supplier-quality-api';
import { qualityTrendSample, supplierQualitySample } from './supplier-quality-sample';

/** In-memory figures for stories and tests: the same for every period, one trend for each supplier. */
export class MemorySupplierQualityApi implements SupplierQualityApi {
  constructor(
    private readonly quality: SupplierQuality = supplierQualitySample,
    private readonly trend: QualityTrend = qualityTrendSample,
    private readonly trendsBySupplier: ReadonlyMap<string, QualityTrend> = new Map(),
  ) {}

  supplierQuality({ months }: SupplierQualityQuery): Promise<SupplierQuality> {
    return Promise.resolve({ ...this.quality, period: { ...this.quality.period, months } });
  }

  qualityTrend({ supplierId }: QualityTrendQuery): Promise<QualityTrend> {
    const ofSupplier = supplierId === undefined ? undefined : this.trendsBySupplier.get(supplierId);
    return Promise.resolve(ofSupplier ?? this.trend);
  }
}
