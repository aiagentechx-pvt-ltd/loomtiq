import type { StockAttribute } from '@loomtiq/contracts';
import { checkAttributeValues, type TrackingDefinitions } from '@loomtiq/inventory';
import type { PackageAttributeProblem, PackageType } from '@loomtiq/purchasing';

interface PackageSetup {
  readonly packageTypes: readonly PackageType[];
  readonly trackingDefinitions: TrackingDefinitions;
}

/**
 * The problems with the attributes declared on a package: values inventory's rules refuse, then
 * the required attributes left out. A type the edition does not offer is a bug in the caller.
 */
export function checkPackageAttributes(
  packages: PackageSetup,
  typeKey: string,
  attributes: readonly StockAttribute[],
): PackageAttributeProblem[] {
  const type = packages.packageTypes.find((candidate) => candidate.typeKey === typeKey);
  if (!type) {
    throw new Error(`Package type ${typeKey} is not set up for the edition.`);
  }
  const invalid = checkAttributeValues(packages.trackingDefinitions.attributes, {
    target: 'handling_unit',
    values: attributes,
    handlingUnitTypeKey: typeKey,
    handlingUnitTypes: packages.trackingDefinitions.handlingUnitTypes,
  }).map(({ attributeCode }) => ({ attributeCode, problem: 'invalid' as const }));
  const declaredCodes = new Set(attributes.map((attribute) => attribute.code));
  const missing = type.attributes
    .filter((attribute) => attribute.required && !declaredCodes.has(attribute.code))
    .map((attribute) => ({ attributeCode: attribute.code, problem: 'missing' as const }));
  return [...invalid, ...missing];
}
