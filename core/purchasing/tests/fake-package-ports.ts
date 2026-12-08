import type { StockAttribute } from '@loomtiq/contracts';
import type { PackageType, PurchasingPorts } from '../index';

const lengthAttribute = {
  code: 'actual_length',
  label: 'Actual length',
  valueType: 'decimal' as const,
  unit: 'MTR',
  unitDecimals: 6,
  required: true,
  allowedValues: null,
};
const dyedOnAttribute = {
  code: 'dyed_on',
  label: 'Dyed on',
  valueType: 'date' as const,
  unit: null,
  unitDecimals: null,
  required: true,
  allowedValues: null,
};

/** Box (no attributes), carton (length), roll (length and dye date). */
export const fakePackageTypes: readonly PackageType[] = [
  { typeKey: 'box', label: 'Box', attributes: [] },
  { typeKey: 'carton', label: 'Carton', attributes: [lengthAttribute] },
  { typeKey: 'roll', label: 'Roll', attributes: [lengthAttribute, dyedOnAttribute] },
];

const DECIMAL_VALUE = /^-?\d+(\.\d+)?$/;
const DATE_VALUE = /^\d{4}-\d{2}-\d{2}$/;

function valueFits(
  definition: PackageType['attributes'][number],
  attribute: StockAttribute,
): boolean {
  if (definition.valueType === 'decimal') {
    return (
      attribute.unit === definition.unit &&
      DECIMAL_VALUE.test(attribute.value) &&
      (attribute.value.split('.')[1]?.length ?? 0) <= (definition.unitDecimals ?? 0)
    );
  }
  if (definition.valueType === 'date') {
    return attribute.unit === undefined && DATE_VALUE.test(attribute.value);
  }
  return attribute.unit === undefined && attribute.value.length > 0;
}

/** Stands in for the host: unknown codes, bad values, and required codes left out. */
export const fakePackagePorts: Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes'> = {
  packageTypes: () => fakePackageTypes,
  checkPackageAttributes: (typeKey, attributes) => {
    const type = fakePackageTypes.find((candidate) => candidate.typeKey === typeKey);
    const declaredCodes = new Set(attributes.map((attribute) => attribute.code));
    const invalid = attributes
      .filter((attribute) => {
        const definition = type?.attributes.find((candidate) => candidate.code === attribute.code);
        return definition === undefined || !valueFits(definition, attribute);
      })
      .map((attribute) => ({ attributeCode: attribute.code, problem: 'invalid' as const }));
    const missing = (type?.attributes ?? [])
      .filter((definition) => definition.required && !declaredCodes.has(definition.code))
      .map((definition) => ({ attributeCode: definition.code, problem: 'missing' as const }));
    return [...invalid, ...missing];
  },
};
