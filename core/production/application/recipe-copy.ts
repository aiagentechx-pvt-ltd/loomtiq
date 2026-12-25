import type { Quantity } from '@loomtiq/quantity';
import { scaleRecipe, type ResidueDoesNotFit, type ScaledRecipe } from '../domain/scale-recipe';
import type { OrderLineCopy, OrderOutputCopy } from '../infra/order-repository';
import type {
  RecipeLineRow,
  RecipeOutputRow,
  RecipeVersionRow,
  VersionParts,
} from '../infra/recipe-repository';
import type { ItemRecord } from './ports';

type ItemsById = ReadonlyMap<string, ItemRecord>;

export interface VersionToCopy {
  readonly version: RecipeVersionRow;
  readonly parts: VersionParts;
  readonly items: ItemsById;
}

/** Where the lines of a copy go in the order. */
interface CopyPlacement {
  /** The number of the order's last line so far. */
  readonly afterLine: number;
  /** Null for the order's own recipe. */
  readonly packedOutputNumber: number | null;
}

/** The checks of the table say which figures a version of each basis has. */
function figure(value: string | null, record: { readonly id: string }): string {
  if (value === null) {
    throw new Error(`Recipe record ${record.id} lacks a figure of its basis.`);
  }
  return value;
}

export function itemIn(items: ItemsById, itemId: string): ItemRecord {
  const item = items.get(itemId);
  if (item === undefined) {
    throw new Error(`Item ${itemId} was not looked up.`);
  }
  return item;
}

const shareOf = (output: RecipeOutputRow) => ({
  kind: 'share' as const,
  percent: figure(output.expectedPercent, output),
});

const expectedOf = (output: RecipeOutputRow) =>
  output.expectedPercent === null
    ? {
        kind: 'quantity' as const,
        quantity: {
          value: figure(output.expectedValue, output),
          unit: figure(output.expectedUnit, output),
        },
      }
    : shareOf(output);

/** Scales a stored version to this much of its item. */
export function scaledVersion(
  { version, parts, items }: VersionToCopy,
  quantity: Quantity,
): ScaledRecipe | ResidueDoesNotFit {
  const rounding = ({ itemId }: { itemId: string }) => {
    const { baseUnit, baseDecimals } = itemIn(items, itemId);
    return { baseUnit, baseDecimals };
  };
  if (version.basis === 'by_percentage') {
    const lines = parts.lines.map((line) => ({
      ...rounding(line),
      lineNumber: line.lineNumber,
      percentage: figure(line.percentage, line),
      isBalance: line.isBalance,
    }));
    const outputs = parts.outputs.map((output) => ({
      ...rounding(output),
      outputNumber: output.outputNumber,
      expected: shareOf(output),
    }));
    return scaleRecipe({ basis: 'by_percentage', lines, outputs }, quantity);
  }
  const lines = parts.lines.map((line) => ({
    ...rounding(line),
    lineNumber: line.lineNumber,
    quantity: { value: figure(line.quantityValue, line), unit: figure(line.quantityUnit, line) },
    isLinked: line.linkAttributeKey !== null,
  }));
  const outputs = parts.outputs.map((output) => ({
    ...rounding(output),
    outputNumber: output.outputNumber,
    expected: expectedOf(output),
  }));
  const baseBatch = { value: figure(version.batchQuantity, version), unit: version.batchUnit };
  return scaleRecipe({ basis: 'by_quantity', baseBatch, lines, outputs }, quantity);
}

/** The scaled one of a line or an output. A version is scaled with all of them, so a missing one is a fault. */
function scaledOf<Figure>(found: Figure | undefined, named: { readonly id: string }): Figure {
  if (found === undefined) {
    throw new Error(`Recipe record ${named.id} was left out when its version was scaled.`);
  }
  return found;
}

/** The lines of the version as the order keeps them. */
export function copiedLines(
  { parts, items }: VersionToCopy,
  { lines, residue }: ScaledRecipe,
  { afterLine, packedOutputNumber }: CopyPlacement,
): OrderLineCopy[] {
  return parts.lines.map((line: RecipeLineRow) => {
    const { lineNumber, itemId, variantId, stage, underPercent, overPercent } = line;
    const { exact, rounded } = scaledOf(
      lines.find((scaled) => scaled.lineNumber === lineNumber),
      line,
    );
    const lineResidue = residue?.lineNumber === lineNumber ? residue.quantity : null;
    return {
      lineNumber: afterLine + lineNumber,
      packedOutputNumber,
      itemId,
      variantId,
      stage,
      exactValue: exact.value,
      exactUnit: exact.unit,
      roundedValue: rounded?.value ?? null,
      baseUnit: itemIn(items, itemId).baseUnit,
      residueValue: lineResidue?.value ?? null,
      residueUnit: lineResidue?.unit ?? null,
      underPercent,
      overPercent,
      linkAttributeKey: line.linkAttributeKey,
      linkRule: line.linkRule,
    };
  });
}

/** The outputs of the order's own version, with what each is expected to bring in. */
export const copiedOutputs = (
  { parts }: VersionToCopy,
  { outputs }: ScaledRecipe,
): OrderOutputCopy[] =>
  parts.outputs.map((output) => {
    const { outputNumber, role, itemId, variantId } = output;
    const { expected } = scaledOf(
      outputs.find((scaled) => scaled.outputNumber === outputNumber),
      output,
    );
    return {
      outputNumber,
      role,
      itemId,
      variantId,
      expectedValue: expected.value,
      expectedUnit: expected.unit,
      packedRecipeVersionId: null,
    };
  });
