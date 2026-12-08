import { inventoryCommandErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { unitInfo } from '@loomtiq/quantity';
import { invalid, refuseWith } from './errors';
import type { PurchasingPorts, UnitRecord } from './ports';
import { assertQuantityDecimals, type QuantityToCheck } from './quantity-decimals';

/** One package on a save line, as the contract sends it. */
interface DeclaredPackageInput {
  readonly label: string;
  readonly typeKey: string;
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly netWeight: { readonly value: string; readonly unit: string } | null;
  readonly grossWeight: { readonly value: string; readonly unit: string } | null;
  readonly attributes: readonly unknown[];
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
function assertWeightIsMass(options: {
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
function assertPackageWeights(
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

/** Type, attributes, line unit and the quantities whose decimals still need a look-up. */
function collectPackageChecks(
  knownTypes: ReadonlySet<string>,
  lines: readonly LineWithPackages[],
): QuantityToCheck[] {
  const decimalsToCheck: QuantityToCheck[] = [];
  lines.forEach((line, lineIndex) => {
    line.units.forEach((unit, unitIndex) => {
      const field = `lines.${lineIndex}.units.${unitIndex}`;
      if (unit.attributes.length > 0) {
        throw invalid(`${field}.attributes`, inventoryCommandErrors.notSupportedYet.message);
      }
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
      decimalsToCheck.push({ field: `${field}.quantity`, quantity: unit.quantity });
      if (unit.netWeight !== null) {
        decimalsToCheck.push({ field: `${field}.netWeight`, quantity: unit.netWeight });
      }
      if (unit.grossWeight !== null) {
        decimalsToCheck.push({ field: `${field}.grossWeight`, quantity: unit.grossWeight });
      }
    });
  });
  return decimalsToCheck;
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
 * Refuses a save whose packages break a type, unit, decimals, weight or sum rule. Attributes are
 * refused until PUR-T08h. Units for every package quantity and weight are read once.
 */
export async function assertDeclaredPackages(
  ports: Pick<PurchasingPorts, 'packageTypes' | 'lookupUnits'>,
  tx: AppDatabase,
  lines: readonly LineWithPackages[],
): Promise<void> {
  const knownTypes = new Set(ports.packageTypes().map((type) => type.typeKey));
  const decimalsToCheck = collectPackageChecks(knownTypes, lines);
  if (decimalsToCheck.length === 0) {
    return;
  }
  const units = await assertQuantityDecimals(ports, tx, decimalsToCheck);
  lines.forEach((line, lineIndex) => {
    line.units.forEach((unit, unitIndex) => {
      assertPackageWeights(units, `lines.${lineIndex}.units.${unitIndex}`, unit);
    });
  });
  assertPackageSums(lines);
}
