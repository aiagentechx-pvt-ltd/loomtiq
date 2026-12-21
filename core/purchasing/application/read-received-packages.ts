import { receivedPackagesSchema, type ReceivedPackages } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findDeclaredPackages } from '../infra/declared-package-repository';
import { findWeighingsOfReceipt } from '../infra/package-weight-queries';
import { findLinesOfExpected, findOrderLineHeads, findReceiptHeader } from '../infra/read-queries';
import { notFound } from './errors';
import {
  isBeyondTolerance,
  latestByPackage,
  reasonLabelsOf,
  weighingView,
} from './package-weighing-view';
import { quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

/** The order lines whose item the host says is not kept in handling units; one policy read for the page. */
async function untrackedOrderLines(
  caller: PurchasingReadCaller,
  tx: AppDatabase,
  orderLineIds: readonly string[],
): Promise<ReadonlySet<string>> {
  const { itemsKeptInUnits } = caller.ports;
  if (itemsKeptInUnits === undefined || orderLineIds.length === 0) {
    return new Set();
  }
  const heads = await findOrderLineHeads(tx, orderLineIds);
  const kept = await itemsKeptInUnits(tx, [...new Set(heads.map((head) => head.itemId))]);
  return new Set(heads.filter((head) => kept.get(head.itemId) === false).map((head) => head.id));
}

/** The declared packages of a goods receipt's expected receipt, in line then insert order, each with its latest weighing. */
export async function readReceivedPackages(
  caller: PurchasingReadCaller,
  goodsReceiptId: string,
): Promise<ReceivedPackages> {
  return readInScope(caller, async (tx) => {
    const receipt = await findReceiptHeader(tx, goodsReceiptId);
    if (!receipt) {
      throw notFound('Goods receipt', goodsReceiptId);
    }
    if (receipt.expectedReceiptId === null) {
      return receivedPackagesSchema.parse({ goodsReceiptId, rows: [], reasonsMissing: 0 });
    }
    const lines = await findLinesOfExpected(tx, receipt.expectedReceiptId);
    const { packages } = await findDeclaredPackages(tx, [receipt.expectedReceiptId]);
    const latest = latestByPackage(await findWeighingsOfReceipt(tx, goodsReceiptId));
    const reasonLabels = reasonLabelsOf(caller.ports.packageWeightRules?.().reasons ?? []);
    const orderLineOf = new Map(lines.map((line) => [line.id, line.purchaseOrderLineId]));
    const untracked = await untrackedOrderLines(caller, tx, [...new Set(orderLineOf.values())]);
    const inLineOrder = [...packages].sort(
      (left, right) =>
        left.expectedReceiptLineId.localeCompare(right.expectedReceiptLineId) ||
        left.id.localeCompare(right.id),
    );
    const rows = inLineOrder.map((stored) => {
      const purchaseOrderLineId = orderLineOf.get(stored.expectedReceiptLineId);
      if (!purchaseOrderLineId) {
        throw new Error(
          `Line ${stored.expectedReceiptLineId} of package ${stored.id} was not visible.`,
        );
      }
      const weighing = latest.get(stored.id);
      return {
        packageId: stored.id,
        packageCode: stored.packageCode,
        label: stored.label,
        typeKey: stored.typeKey,
        lotCode: stored.lotCode,
        purchaseOrderLineId,
        keptInUnits: !untracked.has(purchaseOrderLineId),
        quantity: quantityOf(stored.quantityValue, stored.quantityUnit),
        declaredGrossWeight:
          stored.grossWeightValue === null || stored.grossWeightUnit === null
            ? null
            : quantityOf(stored.grossWeightValue, stored.grossWeightUnit),
        weighing: weighing ? weighingView(weighing, reasonLabels) : null,
      };
    });
    const reasonsMissing = [...latest.values()].filter(
      (weighing) => isBeyondTolerance(weighing) && weighing.reasonCode === null,
    ).length;
    return receivedPackagesSchema.parse({ goodsReceiptId, rows, reasonsMissing });
  });
}
