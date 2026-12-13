import { packageWeightReasonsSchema, type PackageWeightReasons } from '@loomtiq/contracts';
import type { PurchasingPorts } from './ports';

/** The reasons for a weight beyond tolerance, in the edition pack's order. Empty when the host wires no rules. */
export function readPackageWeightReasons(
  ports: Pick<PurchasingPorts, 'packageWeightRules'>,
): PackageWeightReasons {
  return packageWeightReasonsSchema.parse({ rows: ports.packageWeightRules?.().reasons ?? [] });
}
