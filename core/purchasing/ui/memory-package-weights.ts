import type { PackageWeightReasons, ReceivedPackages } from '@loomtiq/contracts';
import { MemoryPurchasingImports } from './memory-purchasing-imports';
import { reasonsMissingOf } from './memory-receiving-helpers';
import type { PurchasingReceivingSample } from './purchasing-receiving-sample';

/** The sample packages and weight reasons of the memory purchasing API. Fixed data, no writes yet. */
export class MemoryPackageWeights extends MemoryPurchasingImports {
  private weights: Pick<PurchasingReceivingSample, 'receivedPackages' | 'packageWeightReasons'> = {
    receivedPackages: [],
    packageWeightReasons: [],
  };
  private hasGoodsReceipt: (goodsReceiptId: string) => boolean = () => false;

  protected bindPackageWeights(
    sample: PurchasingReceivingSample,
    hasGoodsReceipt: (goodsReceiptId: string) => boolean,
  ): void {
    this.weights = sample;
    this.hasGoodsReceipt = hasGoodsReceipt;
  }

  receivedPackages(goodsReceiptId: string): Promise<ReceivedPackages | null> {
    if (!this.hasGoodsReceipt(goodsReceiptId)) return Promise.resolve(null);
    const rows = structuredClone(this.weights.receivedPackages);
    return Promise.resolve({ goodsReceiptId, rows, reasonsMissing: reasonsMissingOf(rows) });
  }

  packageWeightReasons(): Promise<PackageWeightReasons> {
    return Promise.resolve({ rows: structuredClone(this.weights.packageWeightReasons) });
  }
}
