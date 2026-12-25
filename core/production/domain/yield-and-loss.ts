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

/** One packed item, with the line of its recipe that takes the bulk, as the order copied it. */
interface PackedItem {
  /** What the line expects for all the pieces of the order, in the unit the recipe states it in. */
  readonly exact: Quantity;
  readonly expectedPieces: string;
  /** Null when the unit table converts the unit of `exact`. */
  readonly link: Link | null;
  /** How many pieces were filled from the lot. */
  readonly pieces: string;
  /** What the lot has for the attribute of the link. Null when it has nothing, or there is no link. */
  readonly linkValue: Quantity | null;
}

/** One lot of the order's main output, before it is packed. */
interface Bulk {
  /** Null when the main output is not tracked by lot. */
  readonly bulkLot: ProductionOrderPackingUse['bulkLot'];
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

/** What the line expects for the pieces of this lot, in the unit the recipe states it in. */
const forPieces = ({ exact, expectedPieces, pieces }: PackedItem) =>
  parseDecimal(exact.value).times(pieces).dividedBy(expectedPieces);

/** Null when the value of the lot cannot link the units. */
function expectedByLink(item: PackedItem, link: Link, baseUnit: string): ExactDecimalValue | null {
  const { unit } = item.exact;
  const factor = linkFactor(item.linkValue, link.rule, { from: unit, to: baseUnit });
  if (factor === null) {
    return null;
  }
  const inBaseUnits = forPieces(item).times(unitFactor(unit));
  const linked =
    link.rule === 'multiply' ? inBaseUnits.times(factor) : inBaseUnits.dividedBy(factor);
  return linked.dividedBy(unitFactor(baseUnit));
}

/**
 * What packing used of one bulk lot, on every packed item together, against what their recipes
 * expect for these pieces. The difference is the loss, shown and never posted. When the value of
 * the lot cannot link the units of one item, nothing is compared.
 */
export function comparePackingUse(
  bulk: Bulk,
  packedItems: readonly PackedItem[],
): ProductionOrderPackingUse {
  const { bulkLot, baseUnit, baseDecimals, consumed } = bulk;
  assertSameUnit(consumed.unit, baseUnit);
  let exactlyExpected = parseDecimal('0');
  for (const item of packedItems) {
    const { exact, link } = item;
    if (link === null) {
      const byUnitTable = exactIn({ value: forPieces(item), unit: exact.unit }, baseUnit);
      exactlyExpected = exactlyExpected.plus(byUnitTable);
      continue;
    }
    const ofItem = expectedByLink(item, link, baseUnit);
    if (ofItem === null) {
      return { kind: 'not_comparable', bulkLot, consumed, attributeKey: link.attributeKey };
    }
    exactlyExpected = exactlyExpected.plus(ofItem);
  }
  const expected = roundHalfUp(exactlyExpected, baseDecimals);
  return {
    kind: 'compared',
    bulkLot,
    expected: { value: expected, unit: baseUnit },
    consumed,
    loss: { value: subtractDecimal(consumed.value, expected), unit: baseUnit },
  };
}
