import { inventoryCommandErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { invalid, refuseWith } from './errors';
import type { PurchasingPorts } from './ports';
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
 * Refuses a save whose packages break a type, unit, decimals or sum rule. Attributes are refused
 * until PUR-T08h. Weight mass and gross-below-net rules are PUR-T08g2. Units for every package
 * quantity and weight are read once.
 */
export async function assertDeclaredPackages(
  ports: Pick<PurchasingPorts, 'packageTypes' | 'lookupUnits'>,
  tx: AppDatabase,
  lines: readonly LineWithPackages[],
): Promise<void> {
  const knownTypes = new Set(ports.packageTypes().map((type) => type.typeKey));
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

  if (decimalsToCheck.length > 0) {
    await assertQuantityDecimals(ports, tx, decimalsToCheck);
  }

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
