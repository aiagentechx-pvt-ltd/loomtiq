import { productionOrderLimits } from '@loomtiq/contracts';
import { parseDecimal, plainString, roundExact, type ExactDecimalValue } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import { convertsTo, exactIn, unitFactor, type ExactFigure } from './exact-conversion';

interface ScalableLine {
  readonly lineNumber: number;
  readonly baseUnit: string;
  readonly baseDecimals: number;
}

interface PercentageLine extends ScalableLine {
  readonly percentage: string;
  readonly isBalance: boolean;
}

interface QuantityLine extends ScalableLine {
  readonly quantity: Quantity;
  /** Whether a lot attribute links the line's unit to the base unit: it then has no base quantity. */
  readonly isLinked: boolean;
}

interface ExpectedShare {
  readonly kind: 'share';
  readonly percent: string;
}

type ExpectedOutput = ExpectedShare | { readonly kind: 'quantity'; readonly quantity: Quantity };

interface ScalableOutput<Expected extends ExpectedOutput> {
  readonly outputNumber: number;
  readonly expected: Expected;
  readonly baseUnit: string;
  readonly baseDecimals: number;
}

interface VersionByPercentage {
  readonly basis: 'by_percentage';
  readonly lines: readonly PercentageLine[];
  readonly outputs: readonly ScalableOutput<ExpectedShare>[];
}

interface VersionByQuantity {
  readonly basis: 'by_quantity';
  readonly baseBatch: Quantity;
  readonly lines: readonly QuantityLine[];
  readonly outputs: readonly ScalableOutput<ExpectedOutput>[];
}

interface ScaledLine {
  readonly lineNumber: number;
  /** In the unit of the recipe line; by percentage, in that of the order. */
  readonly exact: Quantity;
  /** In the base unit, with the residue if the line takes it. Null on a linked line. */
  readonly rounded: Quantity | null;
}

interface Residue {
  /** In the unit of the order; below zero when the line gives some up. */
  readonly quantity: Quantity;
  readonly lineNumber: number;
}

interface ScaledOutput {
  readonly outputNumber: number;
  readonly expected: Quantity;
}

interface ScaledRecipe {
  readonly kind: 'scaled';
  readonly lines: readonly ScaledLine[];
  readonly outputs: readonly ScaledOutput[];
  /** Null by quantity: lines of different units have no sum to miss. */
  readonly residue: Residue | null;
}

interface ResidueDoesNotFit extends Residue {
  readonly kind: 'residue_does_not_fit';
}

const HUNDRED = '100';

const percentOf = (percent: string, order: Quantity): ExactFigure => ({
  value: parseDecimal(order.value).times(percent).dividedBy(HUNDRED),
  unit: order.unit,
});

/** Divides last, so that a figure that ends is not cut on the way. */
const perBatch = (quantity: Quantity, batch: Quantity, order: Quantity): ExactFigure => ({
  value: parseDecimal(quantity.value)
    .times(order.value)
    .times(unitFactor(order.unit))
    .dividedBy(parseDecimal(batch.value).times(unitFactor(batch.unit))),
  unit: quantity.unit,
});

const cutToExactDecimals = ({ value, unit }: ExactFigure): Quantity => ({
  value: plainString(
    parseDecimal(roundExact(value, productionOrderLimits.exactDecimals, 'half-up')),
  ),
  unit,
});

type RoundingOfItem = Pick<ScalableLine, 'baseUnit' | 'baseDecimals'>;

const roundedToBase = (figure: ExactFigure, item: RoundingOfItem): Quantity => ({
  value: roundExact(exactIn(figure, item.baseUnit), item.baseDecimals, 'half-up'),
  unit: item.baseUnit,
});

/** Lines of the same percentage go by their number, so the order they come in does not matter. */
function residueLineOf(lines: readonly PercentageLine[]): PercentageLine {
  return (
    lines.find((line) => line.isBalance) ??
    lines.reduce((largest, line) => {
      const difference = parseDecimal(line.percentage).comparedTo(largest.percentage);
      const isBefore = line.lineNumber < largest.lineNumber;
      return difference > 0 || (difference === 0 && isBefore) ? line : largest;
    })
  );
}

const inBaseOfDimension = ({ value, unit }: Quantity): ExactDecimalValue =>
  parseDecimal(value).times(unitFactor(unit));

/** The rounded quantity with the residue in it, or null when the item's decimals cannot hold that, or it is below zero. */
function withResidue(
  rounded: Quantity,
  residue: ExactDecimalValue,
  baseDecimals: number,
): Quantity | null {
  const { value, unit } = rounded;
  const exact = parseDecimal(value).plus(residue.dividedBy(unitFactor(unit)));
  const taken = { value: roundExact(exact, baseDecimals, 'half-up'), unit };
  const isExact = inBaseOfDimension(taken).minus(inBaseOfDimension(rounded)).equals(residue);
  return isExact && !exact.isNegative() ? taken : null;
}

const byLineNumber = (left: ScaledLine, right: ScaledLine) => left.lineNumber - right.lineNumber;

/**
 * Every line is rounded alone, and one takes what is then left of the order's quantity, so that the
 * lines add up to it exactly (ADR-0039 D3).
 */
function scaleByPercentage(
  version: VersionByPercentage,
  order: Quantity,
): ScaledRecipe | ResidueDoesNotFit {
  const scaled = version.lines.map((line) => {
    const exact = percentOf(line.percentage, order);
    return { line, exact: cutToExactDecimals(exact), rounded: roundedToBase(exact, line) };
  });
  // In the base unit of the dimension: multiplying by a factor is always exact, dividing is not.
  const residueInDimensionBase = scaled.reduce(
    (rest, { rounded }) => rest.minus(inBaseOfDimension(rounded)),
    inBaseOfDimension(order),
  );
  const residueLine = residueLineOf(version.lines);
  const residue: Residue = {
    quantity: cutToExactDecimals({
      value: residueInDimensionBase.dividedBy(unitFactor(order.unit)),
      unit: order.unit,
    }),
    lineNumber: residueLine.lineNumber,
  };
  const lines: ScaledLine[] = [];
  for (const { line, exact, rounded } of scaled) {
    const own =
      line === residueLine
        ? withResidue(rounded, residueInDimensionBase, line.baseDecimals)
        : rounded;
    if (own === null) {
      return { kind: 'residue_does_not_fit', ...residue };
    }
    lines.push({ lineNumber: line.lineNumber, exact, rounded: own });
  }
  const outputs = version.outputs.map((output) => ({
    outputNumber: output.outputNumber,
    expected: roundedToBase(percentOf(output.expected.percent, order), output),
  }));
  return { kind: 'scaled', lines: lines.sort(byLineNumber), outputs, residue };
}

/** Every line is rounded alone: lines of different units have no sum to miss. */
function scaleByQuantity(version: VersionByQuantity, order: Quantity): ScaledRecipe {
  const { baseBatch } = version;
  if (!convertsTo(order.unit, baseBatch.unit)) {
    throw new RangeError(
      `An order in ${order.unit} does not convert to ${baseBatch.unit}, the unit of the base batch.`,
    );
  }
  const lines = version.lines.map((line) => {
    const exact = perBatch(line.quantity, baseBatch, order);
    return {
      lineNumber: line.lineNumber,
      exact: cutToExactDecimals(exact),
      rounded: line.isLinked ? null : roundedToBase(exact, line),
    };
  });
  const outputs = version.outputs.map((output) => {
    const { outputNumber, expected } = output;
    const exact =
      expected.kind === 'share'
        ? percentOf(expected.percent, order)
        : perBatch(expected.quantity, baseBatch, order);
    return { outputNumber, expected: roundedToBase(exact, output) };
  });
  return { kind: 'scaled', lines: lines.sort(byLineNumber), outputs, residue: null };
}

/**
 * The version for this much of its item, in the order's own unit. Every figure is exact until it is
 * rounded, once and half-up, to the base decimals of its item. The lines come back by number. The
 * version has passed `recipeBasisProblems`. Throws when the order's unit does not convert to the
 * batch's: the command that saves an order refuses that first.
 */
export function scaleRecipe(
  version: VersionByPercentage | VersionByQuantity,
  order: Quantity,
): ScaledRecipe | ResidueDoesNotFit {
  return version.basis === 'by_percentage'
    ? scaleByPercentage(version, order)
    : scaleByQuantity(version, order);
}
