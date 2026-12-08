import { purchasingCommandErrors, type StockAttribute } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { refuseWith } from './errors';
import type { PackageType, PurchasingPorts, UnitRecord } from './ports';

/** One package whose attributes are checked against its type. */
export interface PackageWithAttributes {
  readonly label: string;
  readonly typeKey: string;
  readonly attributes: readonly StockAttribute[];
}

/** The typed columns for one supplier attribute, from its pack value type. */
export function typedAttributeValue(
  valueType: PackageType['attributes'][number]['valueType'],
  attribute: StockAttribute,
): {
  valueText: string | null;
  valueDecimal: string | null;
  valueUnit: string | null;
  valueDate: string | null;
  valueBool: boolean | null;
} {
  const empty = {
    valueText: null,
    valueDecimal: null,
    valueUnit: null,
    valueDate: null,
    valueBool: null,
  };
  switch (valueType) {
    case 'decimal':
      return { ...empty, valueDecimal: attribute.value, valueUnit: attribute.unit ?? null };
    case 'date':
      return { ...empty, valueDate: attribute.value };
    case 'boolean':
      return { ...empty, valueBool: attribute.value === 'true' };
    case 'text':
    case 'enumerated':
      return { ...empty, valueText: attribute.value };
  }
}

/** The stock attribute the typed supplier columns store (the reverse of `typedAttributeValue`). */
export function stockAttributeOf(row: {
  attributeCode: string;
  valueText: string | null;
  valueDecimal: string | null;
  valueUnit: string | null;
  valueDate: string | null;
  valueBool: boolean | null;
}): StockAttribute {
  if (row.valueDecimal !== null) {
    return {
      code: row.attributeCode,
      value: plainString(parseDecimal(row.valueDecimal)),
      source: 'supplier',
      ...(row.valueUnit === null ? {} : { unit: row.valueUnit }),
    };
  }
  if (row.valueDate !== null) {
    return { code: row.attributeCode, value: row.valueDate, source: 'supplier' };
  }
  if (row.valueBool !== null) {
    return {
      code: row.attributeCode,
      value: row.valueBool ? 'true' : 'false',
      source: 'supplier',
    };
  }
  if (row.valueText !== null) {
    return { code: row.attributeCode, value: row.valueText, source: 'supplier' };
  }
  throw new Error(`Attribute ${row.attributeCode} has no typed value.`);
}

/**
 * Refuses attributes that do not belong to the type, fail the host's value rules, miss a required
 * code, or overrun the tenant unit's decimals.
 */
export function assertPackageAttributes(options: {
  readonly ports: Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes'>;
  readonly units: ReadonlyMap<string, UnitRecord>;
  readonly field: string;
  readonly pkg: PackageWithAttributes;
}): void {
  const { ports, units, field, pkg } = options;
  const definitions = new Map(
    (
      ports.packageTypes().find((candidate) => candidate.typeKey === pkg.typeKey)?.attributes ?? []
    ).map((entry) => [entry.code, entry]),
  );
  for (const attribute of pkg.attributes) {
    if (!definitions.has(attribute.code)) {
      refuseWith(
        purchasingCommandErrors.packageAttributeInvalid,
        field,
        `${pkg.label}, ${attribute.code}`,
      );
    }
  }
  const [firstProblem] = ports.checkPackageAttributes(pkg.typeKey, pkg.attributes);
  if (firstProblem?.problem === 'missing') {
    refuseWith(
      purchasingCommandErrors.packageAttributeMissing,
      field,
      `${pkg.label}, ${firstProblem.attributeCode}`,
    );
  }
  if (firstProblem) {
    const attribute = pkg.attributes.find((entry) => entry.code === firstProblem.attributeCode);
    refuseWith(
      purchasingCommandErrors.packageAttributeInvalid,
      field,
      attribute === undefined
        ? `${pkg.label}, ${firstProblem.attributeCode}`
        : `${pkg.label}, ${attribute.value}`,
    );
  }
  for (const attribute of pkg.attributes) {
    if (definitions.get(attribute.code)?.valueType !== 'decimal' || attribute.unit === undefined) {
      continue;
    }
    const unit = units.get(attribute.unit);
    if (unit?.active !== true) {
      refuseWith(
        purchasingCommandErrors.packageAttributeInvalid,
        field,
        `${pkg.label}, ${attribute.code}`,
      );
    } else if (parseDecimal(attribute.value).decimalPlaces() > unit.decimals) {
      refuseWith(
        purchasingCommandErrors.packageAttributeInvalid,
        field,
        `${pkg.label}, ${attribute.value}`,
      );
    }
  }
}
