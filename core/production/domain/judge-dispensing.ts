import {
  productionFloorErrors,
  shelfLifeErrors,
  type productionOrderLimitSides,
  type stockStatuses,
} from '@loomtiq/contracts';
import { addDecimal, ExactDecimal, parseDecimal, toFixedString } from '@loomtiq/decimal';
import { compareQuantity, type Quantity } from '@loomtiq/quantity';
import { assertSameUnit } from './same-unit';

/** The deviation in force for one side of a line: the latest one accepted. */
interface Deviation {
  readonly side: (typeof productionOrderLimitSides)[number];
  readonly quantity: Quantity;
  readonly acceptedById: string;
}

/** An order line as it is judged. Every quantity is in the base unit of its item. */
export interface JudgedLine {
  readonly lineNumber: number;
  /** What the line asks for. Null on a linked line, which has no limits: only a lot's value gives its base quantity. */
  readonly rounded: Quantity | null;
  readonly baseDecimals: number;
  readonly underPercent: string;
  readonly overPercent: string;
  /** At most one for each side. */
  readonly deviations: readonly Deviation[];
  /** The total so far, less what was reversed. */
  readonly dispensed: Quantity;
}

interface StockToDispense {
  readonly lotCode: string | null;
  readonly status: (typeof stockStatuses)[number];
  /** The last day the stock may be used. Null when it has none. */
  readonly expiresOn: string | null;
}

interface Dispensing {
  readonly line: JudgedLine;
  readonly stock: StockToDispense;
  readonly quantity: Quantity;
  readonly dispensedById: string;
  /** Today at the branch, never a date the client sent (ADR-0038). */
  readonly today: string;
}

interface LineLimits {
  readonly lower: Quantity;
  readonly upper: Quantity;
}

interface DispensingRefusal {
  readonly refusal:
    | (typeof productionFloorErrors)[keyof typeof productionFloorErrors]
    | typeof shelfLifeErrors.stockExpired;
  /** The line or the lot, with the figures it was judged on. */
  readonly detail: string;
}

const HUNDRED = '100';

const quantityText = ({ value, unit }: Quantity) => `${value} ${unit}`;

/**
 * The limits by the line's own percentages, cut inwards to the item's decimals, so a limit is never
 * wider than the recipe allows. Null on a linked line.
 */
function recipeLimits(
  line: Pick<JudgedLine, 'rounded' | 'baseDecimals' | 'underPercent' | 'overPercent'>,
): LineLimits | null {
  const { rounded, baseDecimals } = line;
  if (rounded === null) {
    return null;
  }
  const { unit } = rounded;
  const onePercent = parseDecimal(rounded.value).dividedBy(HUNDRED);
  const lowest = onePercent.times(parseDecimal(HUNDRED).minus(line.underPercent));
  const highest = onePercent.times(parseDecimal(HUNDRED).plus(line.overPercent));
  const lower = lowest.toDecimalPlaces(baseDecimals, ExactDecimal.ROUND_UP);
  const upper = highest.toDecimalPlaces(baseDecimals, ExactDecimal.ROUND_DOWN);
  return {
    lower: { value: toFixedString(lower, baseDecimals), unit },
    upper: { value: toFixedString(upper, baseDecimals), unit },
  };
}

/** The limits in force: an accepted one, else the recipe's. Null on a linked line. */
export function lineLimits(line: Omit<JudgedLine, 'dispensed' | 'lineNumber'>): LineLimits | null {
  const limits = recipeLimits(line);
  if (limits === null) {
    return null;
  }
  const accepted = (side: Deviation['side']) =>
    line.deviations.find((limit) => limit.side === side)?.quantity;
  return {
    lower: accepted('lower') ?? limits.lower,
    upper: accepted('upper') ?? limits.upper,
  };
}

/** Why this stock may not be used at all, or null. */
export function judgeStock(stock: StockToDispense, today: string): DispensingRefusal | null {
  const { status, expiresOn } = stock;
  const lot = stock.lotCode ?? 'stock without a lot';
  if (status !== 'available') {
    return { refusal: productionFloorErrors.stockHeld, detail: `${lot}: ${status}` };
  }
  if (expiresOn !== null && expiresOn < today) {
    return { refusal: shelfLifeErrors.stockExpired, detail: `${lot}: ${expiresOn}` };
  }
  return null;
}

/** The total with one more dispensing. Not `addQuantity`: that rounds to the decimals of the unit, and knows no unit of the tenant's own. */
export function totalWith(dispensed: Quantity, quantity: Quantity): Quantity {
  assertSameUnit(dispensed.unit, quantity.unit);
  return { value: addDecimal(dispensed.value, quantity.value), unit: dispensed.unit };
}

/** Why this may not be dispensed, or null. Judged before anything posts, on the total of the line (ADR-0039 D5). */
export function judgeDispensing(dispensing: Dispensing): DispensingRefusal | null {
  const { line, stock, quantity, dispensedById, today } = dispensing;
  const stockRefusal = judgeStock(stock, today);
  if (stockRefusal !== null) {
    return stockRefusal;
  }
  if (line.deviations.some(({ acceptedById }) => acceptedById === dispensedById)) {
    return {
      refusal: productionFloorErrors.deviationAcceptedBySelf,
      detail: `line ${line.lineNumber}`,
    };
  }
  const limits = lineLimits(line);
  const total = totalWith(line.dispensed, quantity);
  if (limits !== null && compareQuantity(total, limits.upper) > 0) {
    return {
      refusal: productionFloorErrors.aboveUpperLimit,
      detail: `line ${line.lineNumber}: ${quantityText(total)} against ${quantityText(limits.upper)}`,
    };
  }
  return null;
}

/**
 * Why this person may not mark the line as finished yet, or null. A total below the recipe's lower
 * limit uses the accepted one, and the person who accepted a deviation does not use it (#1899).
 */
export function judgeFinish(line: JudgedLine, finishedById: string): DispensingRefusal | null {
  const inForce = lineLimits(line);
  const ofRecipe = recipeLimits(line);
  if (inForce === null || ofRecipe === null) {
    return null;
  }
  const againstLimit = ({ lower }: LineLimits) =>
    `line ${line.lineNumber}: ${quantityText(line.dispensed)} against ${quantityText(lower)}`;
  if (compareQuantity(line.dispensed, inForce.lower) < 0) {
    return {
      refusal: productionFloorErrors.belowLowerLimit,
      detail: againstLimit(inForce),
    };
  }
  const acceptedById = line.deviations.find(({ side }) => side === 'lower')?.acceptedById;
  if (acceptedById === finishedById && compareQuantity(line.dispensed, ofRecipe.lower) < 0) {
    return {
      refusal: productionFloorErrors.deviationAcceptedBySelf,
      detail: againstLimit(ofRecipe),
    };
  }
  return null;
}

type NewLimitVerdict =
  | { readonly kind: 'accepted' }
  /** A linked line is not judged, so a limit would do nothing. */
  | { readonly kind: 'no_limits' }
  | { readonly kind: 'reversed'; readonly detail: string };

/** Whether a line may get this limit in place of the one it has on that side. */
export function judgeNewLimit(
  line: JudgedLine,
  side: Deviation['side'],
  quantity: Quantity,
): NewLimitVerdict {
  const limits = lineLimits(line);
  if (limits === null) {
    return { kind: 'no_limits' };
  }
  const lower = side === 'lower' ? quantity : limits.lower;
  const upper = side === 'upper' ? quantity : limits.upper;
  if (compareQuantity(lower, upper) > 0) {
    const detail = `line ${line.lineNumber}: ${quantityText(lower)} above ${quantityText(upper)}`;
    return { kind: 'reversed', detail };
  }
  return { kind: 'accepted' };
}
