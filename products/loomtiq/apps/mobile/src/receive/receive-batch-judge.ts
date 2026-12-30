import type { ReceivedPackages, ReceivedUnits } from '@loomtiq/contracts';
import type { BatchVerdict } from '@loomtiq/mobile-ui';
import { declaredPackageFor } from './receive-packages';
import type { PalletInHand } from './receive-pallets';
import type { PackageTypeRow } from './receive-read';
import { planPackage } from './receive-scan-plan';

export interface BatchRules {
  packages: readonly ReceivedPackages['rows'][number][];
  units: ReceivedUnits | undefined;
  packageTypes: readonly PackageTypeRow[];
  typeLabels: ReadonlyMap<string, string>;
  pallet: PalletInHand;
}

/** Judges a code before anything is sent: a package of this delivery that the pallet may hold and that is not recorded yet. */
export function judgeForBatch(rules: BatchRules, code: string): BatchVerdict {
  const found = declaredPackageFor(rules.packages, code);
  if (found === undefined) return { kind: 'refused', reasonKey: 'floor.receive.batch.notListed' };
  if (rules.units?.units.some(({ packageId }) => packageId === found.packageId)) {
    return { kind: 'refused', reasonKey: 'floor.receive.batch.recordedBefore' };
  }
  const plan = planPackage(found, rules.pallet, rules);
  return plan.kind === 'record'
    ? { kind: 'taken', name: found.packageCode }
    : { kind: 'refused', reasonKey: plan.notice.key, reasonValues: plan.notice.values };
}
