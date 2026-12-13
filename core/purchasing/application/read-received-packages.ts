import { receivedPackagesSchema, type ReceivedPackages } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { checkPackageWeight } from '../domain/package-weight-check';
import { findDeclaredPackages } from '../infra/declared-package-repository';
import { findWeighingsOfReceipt } from '../infra/package-weight-queries';
import { findLinesOfExpected, findReceiptHeader } from '../infra/read-queries';
import { notFound } from './errors';
import { quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

type Weighing = Awaited<ReturnType<typeof findWeighingsOfReceipt>>[number];

const percentOf = (stored: string) => plainString(parseDecimal(stored));

const isBeyondTolerance = (weighing: Weighing) =>
  weighing.result === 'over' || weighing.result === 'under';

/** The newest weighing of each package; `weighings` come newest first. */
function latestByPackage(weighings: readonly Weighing[]) {
  const latest = new Map<string, Weighing>();
  for (const weighing of weighings) {
    if (!latest.has(weighing.expectedReceiptUnitId)) {
      latest.set(weighing.expectedReceiptUnitId, weighing);
    }
  }
  return latest;
}

/** What the stored weighing said when it was made: the tolerance and declared weight are the row's own, never today's pack. */
function weighingView(weighing: Weighing, reasonLabels: ReadonlyMap<string, string>) {
  const declared =
    weighing.declaredGrossWeightValue === null || weighing.declaredGrossWeightUnit === null
      ? null
      : quantityOf(weighing.declaredGrossWeightValue, weighing.declaredGrossWeightUnit);
  const tolerance =
    weighing.overPercent === null || weighing.underPercent === null
      ? null
      : {
          overPercent: percentOf(weighing.overPercent),
          underPercent: percentOf(weighing.underPercent),
        };
  const measured = quantityOf(weighing.grossWeightValue, weighing.grossWeightUnit);
  const check = checkPackageWeight({ declared, measured, tolerance });
  return {
    weighingId: weighing.id,
    grossWeight: measured,
    result: weighing.result,
    difference: check.difference === null ? null : { value: check.difference, unit: measured.unit },
    differencePercent: check.differencePercent,
    tolerance,
    reason:
      weighing.reasonCode === null
        ? null
        : {
            code: weighing.reasonCode,
            label: reasonLabels.get(weighing.reasonCode) ?? weighing.reasonCode,
          },
    weighedAt: weighing.weighedAt.toISOString(),
    weighedBy: { id: weighing.weighedById, name: weighing.weighedByName },
  };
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
    const reasonLabels = new Map(
      (caller.ports.packageWeightRules?.().reasons ?? []).map((reason) => [
        reason.code,
        reason.label,
      ]),
    );
    const orderLineOf = new Map(lines.map((line) => [line.id, line.purchaseOrderLineId]));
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
