import { readPackageWeightFindings, type PackageWeightRules } from '@loomtiq/purchasing';
import type { QualityPorts } from '@loomtiq/quality';

/** The findings of a goods receipt line. Another source document has none. */
export function receivingFindingsPort(
  packageWeightRules: PackageWeightRules | undefined,
): NonNullable<QualityPorts['receivingFindings']> {
  return async (tx, source) => {
    if (source.module !== 'purchasing' || source.type !== 'goods_receipt') {
      return [];
    }
    return readPackageWeightFindings(
      tx,
      { goodsReceiptId: source.id, goodsReceiptLineId: source.lineId },
      packageWeightRules?.reasons ?? [],
    );
  };
}
