import { parseDecimal, plainString } from '@loomtiq/decimal';
import { checkPackageWeight } from '../domain/package-weight-check';
import type { PackageWeightRules } from '../domain/package-weight-pack';
import type { findWeighingsOfReceipt } from '../infra/package-weight-queries';
import { quantityOf } from './read-support';

export type Weighing = Awaited<ReturnType<typeof findWeighingsOfReceipt>>[number];

const percentOf = (stored: string) => plainString(parseDecimal(stored));

export const isBeyondTolerance = (weighing: Weighing) =>
  weighing.result === 'over' || weighing.result === 'under';

/** The newest weighing of each package; `weighings` come newest first. */
export function latestByPackage(weighings: readonly Weighing[]) {
  const latest = new Map<string, Weighing>();
  for (const weighing of weighings) {
    if (!latest.has(weighing.expectedReceiptUnitId)) {
      latest.set(weighing.expectedReceiptUnitId, weighing);
    }
  }
  return latest;
}

/** Reason code to label, in the edition's words. */
export function reasonLabelsOf(reasons: PackageWeightRules['reasons']): Map<string, string> {
  return new Map(reasons.map((reason) => [reason.code, reason.label]));
}

/** What the stored weighing said when it was made: the tolerance and declared weight are the row's own, never today's pack. */
export function weighingView(weighing: Weighing, reasonLabels: ReadonlyMap<string, string>) {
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
    declaredGrossWeight: declared,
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
