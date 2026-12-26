import { packageIssueReasonsSchema, type PackageIssueReasons } from '@loomtiq/contracts';
import type { PurchasingPorts } from './ports';

/** The reasons to flag a package, in the edition pack's order. Empty when the host wires none. */
export function readPackageIssueReasons(
  ports: Pick<PurchasingPorts, 'packageIssueReasons'>,
): PackageIssueReasons {
  return packageIssueReasonsSchema.parse({ rows: ports.packageIssueReasons?.() ?? [] });
}
