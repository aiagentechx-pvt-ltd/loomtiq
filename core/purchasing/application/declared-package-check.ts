import { purchasingCommandErrors, type StockAttribute } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { unitInfo } from '@loomtiq/quantity';
import { refuseWith } from './errors';
import { assertPackageAttributes } from './package-attribute-check';
import type { PurchasingPorts, UnitRecord } from './ports';
import {
  assertQuantitiesFit,
  type ListedAndEntryUnits,
  type QuantityToCheck,
} from './quantity-decimals';

/** One package on a save line, as the contract sends it. */
export interface DeclaredPackageInput {
  readonly label: string;
  readonly typeKey: string;
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly netWeight: { readonly value: string; readonly unit: string } | null;
  readonly grossWeight: { readonly value: string; readonly unit: string } | null;
  readonly attributes: readonly StockAttribute[];
}

/** One save line with its packages. */
interface LineWithPackages {
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly units: readonly DeclaredPackageInput[];
}

const shown = (value: string): string => plainString(parseDecimal(value));

/**
 * A weight must be in a mass unit; names the package and the weight field. The dimension comes from
 * the unit's standard code, because a tenant may name its units differently (KG for KGM).
 */
export function assertWeightIsMass(options: {
  readonly units: ReadonlyMap<string, UnitRecord>;
  readonly field: string;
  readonly label: string;
  readonly weightField: 'netWeight' | 'grossWeight';
  readonly weight: { readonly value: string; readonly unit: string };
}): void {
  const standardCode = options.units.get(options.weight.unit)?.standardCode;
  if (standardCode === undefined || unitInfo(standardCode).dimension !== 'mass') {
    refuseWith(
      purchasingCommandErrors.unitNotAllowed,
      `${options.field}.${options.weightField}`,
      `${options.label}, ${options.weight.unit}`,
    );
  }
}

/** Mass units for each set weight, then gross must not be below net (same unit by contract). */
export function assertPackageWeights(
  units: ReadonlyMap<string, UnitRecord>,
  field: string,
  unit: DeclaredPackageInput,
): void {
  if (unit.netWeight !== null) {
    assertWeightIsMass({
      units,
      field,
      label: unit.label,
      weightField: 'netWeight',
      weight: unit.netWeight,
    });
  }
  if (unit.grossWeight !== null) {
    assertWeightIsMass({
      units,
      field,
      label: unit.label,
      weightField: 'grossWeight',
      weight: unit.grossWeight,
    });
  }
  if (unit.netWeight === null || unit.grossWeight === null) {
    return;
  }
  if (compareDecimal(unit.grossWeight.value, unit.netWeight.value) < 0) {
    refuseWith(purchasingCommandErrors.grossBelowNet, `${field}.grossWeight`, unit.label);
  }
}

/** Checks type and line unit; gives the quantities and weights whose decimals still need a check. */
function collectPackageChecks(
  knownTypes: ReadonlySet<string>,
  lines: readonly LineWithPackages[],
): { quantities: QuantityToCheck[]; weights: QuantityToCheck[]; attributeUnitCodes: string[] } {
  const quantities: QuantityToCheck[] = [];
  const weights: QuantityToCheck[] = [];
  const attributeUnitCodes: string[] = [];
  lines.forEach((line, lineIndex) => {
    line.units.forEach((unit, unitIndex) => {
      const field = `lines.${lineIndex}.units.${unitIndex}`;
      if (!knownTypes.has(unit.typeKey)) {
        refuseWith(
          purchasingCommandErrors.packageTypeUnknown,
          `${field}.typeKey`,
          `${unit.label}, ${unit.typeKey}`,
        );
      }
      if (unit.quantity.unit !== line.quantity.unit) {
        refuseWith(
          purchasingCommandErrors.unitNotAllowed,
          `${field}.quantity`,
          `${unit.label}, ${unit.quantity.unit}, line ${line.quantity.unit}`,
        );
      }
      quantities.push({ field: `${field}.quantity`, quantity: unit.quantity });
      if (unit.netWeight !== null) {
        weights.push({ field: `${field}.netWeight`, quantity: unit.netWeight });
      }
      if (unit.grossWeight !== null) {
        weights.push({ field: `${field}.grossWeight`, quantity: unit.grossWeight });
      }
      for (const attribute of unit.attributes) {
        if (attribute.unit !== undefined) {
          attributeUnitCodes.push(attribute.unit);
        }
      }
    });
  });
  return { quantities, weights, attributeUnitCodes };
}

/** Package quantities on a line must add up to the line quantity. */
function assertPackageSums(lines: readonly LineWithPackages[]): void {
  lines.forEach((line, lineIndex) => {
    if (line.units.length === 0) {
      return;
    }
    const sum = line.units.reduce((total, unit) => addDecimal(total, unit.quantity.value), '0');
    if (compareDecimal(sum, line.quantity.value) !== 0) {
      refuseWith(
        purchasingCommandErrors.packagesDoNotAddUp,
        `lines.${lineIndex}.quantity`,
        `sum ${shown(sum)}, line ${shown(line.quantity.value)}`,
      );
    }
  });
}

/**
 * Refuses a save whose packages break a type, attribute, unit, decimals, weight or sum rule. A
 * package has the unit of its line, so its quantity follows the entry limit the line was checked
 * with. Weights and attributes follow the unit list; their units not on a line are read once.
 */
export async function assertDeclaredPackages(
  ports: Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes' | 'lookupUnits'>,
  tx: AppDatabase,
  declared: {
    readonly lines: readonly LineWithPackages[];
    readonly lineUnits: ListedAndEntryUnits;
  },
): Promise<void> {
  const { lines, lineUnits } = declared;
  const knownTypes = new Set(ports.packageTypes().map((type) => type.typeKey));
  const { quantities, weights, attributeUnitCodes } = collectPackageChecks(knownTypes, lines);
  const units = new Map<string, UnitRecord>(lineUnits.listedUnits);
  const weightUnitCodes = weights.map((weight) => weight.quantity.unit);
  const missingUnits = [...new Set([...weightUnitCodes, ...attributeUnitCodes])].filter(
    (code) => !units.has(code),
  );
  if (missingUnits.length > 0) {
    for (const [code, unit] of await ports.lookupUnits(tx, missingUnits)) {
      units.set(code, unit);
    }
  }
  assertQuantitiesFit([
    ...quantities.map((checked) => ({
      ...checked,
      unit: lineUnits.entryUnits.get(checked.quantity.unit),
    })),
    ...weights.map((weight) => ({ ...weight, unit: units.get(weight.quantity.unit) })),
  ]);
  lines.forEach((line, lineIndex) => {
    line.units.forEach((unit, unitIndex) => {
      const field = `lines.${lineIndex}.units.${unitIndex}`;
      assertPackageWeights(units, field, unit);
      assertPackageAttributes({
        ports,
        units,
        field: `${field}.attributes`,
        pkg: unit,
      });
    });
  });
  assertPackageSums(lines);
}
