import { purchasingCommandErrors, type StockAttribute } from '@loomtiq/contracts';
import type { PackageAttributeProblem, PurchasingPorts } from './ports';

/** A business refusal with its contract code. */
interface Refusal {
  readonly code: string;
  readonly message: string;
}

const refusalOfProblem: Readonly<Record<PackageAttributeProblem['problem'], Refusal>> = {
  missing: purchasingCommandErrors.packageAttributeMissing,
  invalid: purchasingCommandErrors.packageAttributeInvalid,
};

/** The first reason a declared package cannot be kept, or null when its type and attributes fit. */
export function declaredPackageRefusal(
  ports: Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes'>,
  declared: { readonly typeKey: string; readonly attributes: readonly StockAttribute[] },
): Refusal | null {
  const isKnownType = ports.packageTypes().some((type) => type.typeKey === declared.typeKey);
  if (!isKnownType) {
    return purchasingCommandErrors.packageTypeUnknown;
  }
  const [firstProblem] = ports.checkPackageAttributes(declared.typeKey, declared.attributes);
  return firstProblem ? refusalOfProblem[firstProblem.problem] : null;
}
