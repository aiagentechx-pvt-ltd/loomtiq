import type { ProductionOrderPackingUse, recipeLinkRules } from '@loomtiq/contracts';
import { parseDecimal, subtractDecimal, type ExactDecimalValue } from '@loomtiq/decimal';
import {
  isKnownUnit,
  quantityFromExact,
  unitInfo,
  type Quantity,
  type UnitDimension,
} from '@loomtiq/quantity';
import { exactIn, roundHalfUp, unitFactor } from './exact-conversion';
import { assertSameUnit } from './same-unit';

interface Link {
  readonly attributeKey: string;
  readonly rule: (typeof recipeLinkRules)[number];
}

/** Pieces filled from one bulk lot. */
interface PackedFromLot {
  readonly pieces: string;
  /** What the lot has for the attribute of the link. Null when it has nothing, or there is no link. */
  readonly linkValue: Quantity | null;
}

/** One packed item, with the line of its recipe that takes the bulk, as the order copied it. */
interface PackedItem {
  /** What the line expects for all the pieces of the order, in the unit the recipe states it in. */
  readonly exact: Quantity;
  readonly expectedPieces: string;
  /** Null when the unit table converts the unit of `exact`. */
  readonly link: Link | null;
  readonly lots: readonly PackedFromLot[];
}

/** The order's main output, before it is packed. */
interface Bulk {
  readonly baseUnit: string;
  readonly baseDecimals: number;
  readonly consumed: Quantity;
}

interface LinkedDimensions {
  readonly of: UnitDimension;
  readonly per: UnitDimension;
  /** Base units of `of` for one base unit of `per`, when the value is one of its own base unit. */
  readonly scale: string;
}

/** The attribute values that link two units: so much of one dimension per so much of another. */
const linkedDimensions: Partial<Record<UnitDimension, LinkedDimensions>> = {
  mass_per_volume: { of: 'mass', per: 'volume', scale: '1' },
  // Stated in grams, while the base unit of mass is the kilogram.
  mass_per_area: { of: 'mass', per: 'area', scale: '0.001' },
};

const PERCENT = 'P1';
const HUNDRED = '100';

/** What came in against what was expected, in percent. Null when nothing was expected. */
export function yieldOf(reported: Quantity, expected: Quantity): Quantity | null {
  assertSameUnit(reported.unit, expected.unit);
  const expectedValue = parseDecimal(expected.value);
  if (expectedValue.isZero()) {
    return null;
  }
  const share = parseDecimal(reported.value).times(HUNDRED).dividedBy(expectedValue);
  return quantityFromExact(share, PERCENT, 'half-up');
}

const dimensionOf = (unit: string) => (isKnownUnit(unit) ? unitInfo(unit).dimension : null);

/**
 * What a figure is multiplied or divided by to reach the base unit, both in the base units of their
 * dimensions. Null when the lot has no value above zero, or its unit does not link the two.
 */
function linkFactor(
  linkValue: Quantity | null,
  rule: Link['rule'],
  units: { readonly from: string; readonly to: string },
): ExactDecimalValue | null {
  if (linkValue === null || !parseDecimal(linkValue.value).greaterThan(0)) {
    return null;
  }
  const valueDimension = dimensionOf(linkValue.unit);
  const linked = valueDimension === null ? undefined : linkedDimensions[valueDimension];
  if (linked === undefined) {
    return null;
  }
  const [from, to] = rule === 'multiply' ? [linked.per, linked.of] : [linked.of, linked.per];
  if (dimensionOf(units.from) !== from || dimensionOf(units.to) !== to) {
    return null;
  }
  return parseDecimal(linkValue.value).times(unitFactor(linkValue.unit)).times(linked.scale);
}

/** What the line expects for these pieces. Divided after the lots are added up, so that splitting pieces over lots changes nothing. */
const forPieces = ({ exact, expectedPieces }: PackedItem, pieces: ExactDecimalValue) =>
  parseDecimal(exact.value).times(pieces).dividedBy(expectedPieces);

function expectedByUnitTable(item: PackedItem, baseUnit: string): ExactDecimalValue {
  const pieces = item.lots.reduce((sum, lot) => sum.plus(lot.pieces), parseDecimal('0'));
  return exactIn({ value: forPieces(item, pieces), unit: item.exact.unit }, baseUnit);
}

/** Null when the value of one lot cannot link the units. */
function expectedByLink(item: PackedItem, link: Link, baseUnit: string): ExactDecimalValue | null {
  const { unit } = item.exact;
  let weightedPieces = parseDecimal('0');
  for (const { pieces, linkValue } of item.lots) {
    const factor = linkFactor(linkValue, link.rule, { from: unit, to: baseUnit });
    if (factor === null) {
      return null;
    }
    const counted = parseDecimal(pieces);
    weightedPieces = weightedPieces.plus(
      link.rule === 'multiply' ? counted.times(factor) : counted.dividedBy(factor),
    );
  }
  return forPieces(item, weightedPieces).times(unitFactor(unit)).dividedBy(unitFactor(baseUnit));
}

/**
 * What packing used of the bulk, on every packed item of the order together, against what their
 * recipes expect for these pieces. The difference is the loss, shown and never posted. When the
 * value of one lot cannot link the units, nothing is compared.
 */
export function comparePackingUse(
  bulk: Bulk,
  packedItems: readonly PackedItem[],
): ProductionOrderPackingUse {
  const { baseUnit, baseDecimals, consumed } = bulk;
  assertSameUnit(consumed.unit, baseUnit);
  let exactlyExpected = parseDecimal('0');
  for (const item of packedItems) {
    const { link } = item;
    if (link === null) {
      exactlyExpected = exactlyExpected.plus(expectedByUnitTable(item, baseUnit));
      continue;
    }
    const ofItem = expectedByLink(item, link, baseUnit);
    if (ofItem === null) {
      return { kind: 'not_comparable', consumed, attributeKey: link.attributeKey };
    }
    exactlyExpected = exactlyExpected.plus(ofItem);
  }
  const expected = roundHalfUp(exactlyExpected, baseDecimals);
  return {
    kind: 'compared',
    expected: { value: expected, unit: baseUnit },
    consumed,
    loss: { value: subtractDecimal(consumed.value, expected), unit: baseUnit },
  };
}
