import type { PackageType, PurchasingPorts } from '../index';

/** The package types the tests declare: a box with no attributes, a carton that must give its length. */
export const fakePackageTypes: readonly PackageType[] = [
  { typeKey: 'box', label: 'Box', attributes: [] },
  {
    typeKey: 'carton',
    label: 'Carton',
    attributes: [
      {
        code: 'actual_length',
        label: 'Actual length',
        valueType: 'decimal',
        unit: 'MTR',
        unitDecimals: 6,
        required: true,
        allowedValues: null,
      },
    ],
  },
];

const DECIMAL_VALUE = /^-?\d+(\.\d+)?$/;

/** Stands in for the host: reports a required attribute left out and a value that is not a decimal. */
export const fakePackagePorts: Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes'> = {
  packageTypes: () => fakePackageTypes,
  checkPackageAttributes: (typeKey, attributes) => {
    const type = fakePackageTypes.find((candidate) => candidate.typeKey === typeKey);
    const declaredCodes = new Set(attributes.map((attribute) => attribute.code));
    const invalid = attributes
      .filter((attribute) => {
        const definition = type?.attributes.find((candidate) => candidate.code === attribute.code);
        return !definition || !DECIMAL_VALUE.test(attribute.value);
      })
      .map((attribute) => ({ attributeCode: attribute.code, problem: 'invalid' as const }));
    const missing = (type?.attributes ?? [])
      .filter((definition) => definition.required && !declaredCodes.has(definition.code))
      .map((definition) => ({ attributeCode: definition.code, problem: 'missing' as const }));
    return [...invalid, ...missing];
  },
};
