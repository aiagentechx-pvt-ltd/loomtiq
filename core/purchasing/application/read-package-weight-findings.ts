import { receivingFindingSchema, type ReceivingFinding } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { PackageWeightRules } from '../domain/package-weight-pack';
import { findDeclaredPackages } from '../infra/declared-package-repository';
import { findGoodsReceiptLines } from '../infra/goods-receipt-repository';
import { findWeighingsOfReceipt } from '../infra/package-weight-queries';
import { findLinesOfExpected, findReceiptHeader } from '../infra/read-queries';
import { notFound } from './errors';
import {
  isBeyondTolerance,
  latestByPackage,
  reasonLabelsOf,
  weighingView,
} from './package-weighing-view';

/** The packages of one goods receipt line whose latest weighing is beyond tolerance, for the line's inspection request. */
export async function readPackageWeightFindings(
  tx: AppDatabase,
  target: { goodsReceiptId: string; goodsReceiptLineId: string },
  reasons: PackageWeightRules['reasons'],
): Promise<ReceivingFinding[]> {
  const receipt = await findReceiptHeader(tx, target.goodsReceiptId);
  if (!receipt) {
    throw notFound('Goods receipt', target.goodsReceiptId);
  }
  if (receipt.expectedReceiptId === null) {
    return [];
  }
  const receiptLine = (await findGoodsReceiptLines(tx, receipt.id)).find(
    (line) => line.id === target.goodsReceiptLineId,
  );
  if (!receiptLine) {
    throw notFound('Goods receipt line', target.goodsReceiptLineId);
  }
  const expectedLineIds = new Set(
    (await findLinesOfExpected(tx, receipt.expectedReceiptId))
      .filter((line) => line.purchaseOrderLineId === receiptLine.purchaseOrderLineId)
      .map((line) => line.id),
  );
  const { packages } = await findDeclaredPackages(tx, [receipt.expectedReceiptId]);
  const latest = latestByPackage(await findWeighingsOfReceipt(tx, receipt.id));
  const reasonLabels = reasonLabelsOf(reasons);
  return packages
    .filter((stored) => expectedLineIds.has(stored.expectedReceiptLineId))
    .sort((left, right) => left.id.localeCompare(right.id))
    .flatMap((stored) => {
      const weighing = latest.get(stored.id);
      if (!weighing || !isBeyondTolerance(weighing)) {
        return [];
      }
      const view = weighingView(weighing, reasonLabels);
      return receivingFindingSchema.parse({
        packageCode: stored.packageCode,
        packageLabel: stored.label,
        kind: 'gross_weight',
        declared: view.declaredGrossWeight,
        measured: view.grossWeight,
        difference: view.difference,
        differencePercent: view.differencePercent,
        tolerance: view.tolerance,
        result: view.result,
        reason: view.reason,
      });
    });
}
