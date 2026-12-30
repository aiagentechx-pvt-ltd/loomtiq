import { unpostedDiscrepancyKinds, type GoodsReceiptLine, type Quantity } from '@loomtiq/contracts';
import {
  addDecimal,
  compareDecimal,
  ExactDecimal,
  parseDecimal,
  plainString,
  subtractDecimal,
} from '@loomtiq/decimal';
import { isNumber } from './receiving-lots';
import { keptOpenValue, toleranceResult, type ClosedBefore } from './receiving-tolerance';

type RecordedDiscrepancy = Pick<
  GoodsReceiptLine['discrepancies'][number],
  'kind' | 'disposition' | 'quantity'
>;

const removedDispositions: readonly string[] = ['return', 'claim'];

/** Mirrors `isDamagedOrWrong` in domain/accepted-quantity.ts. */
function isDamagedOrWrong({ kind }: RecordedDiscrepancy): boolean {
  return unpostedDiscrepancyKinds.some((unposted) => unposted === kind);
}

/** Mirrors the server rule in domain/accepted-quantity.ts: short goods never reached the count. */
function isRemovedFromCount(entry: RecordedDiscrepancy): boolean {
  if (entry.kind === 'short') return false;
  return isDamagedOrWrong(entry) || removedDispositions.includes(entry.disposition);
}

function sumOf(discrepancies: readonly RecordedDiscrepancy[]): string {
  return discrepancies.reduce((total, { quantity }) => addDecimal(total, quantity.value), '0');
}

/** The goods on record as damaged or wrong, whatever is decided about them. */
export function damagedOrWrongValue(discrepancies: readonly RecordedDiscrepancy[]): string {
  return sumOf(discrepancies.filter(isDamagedOrWrong));
}

/** What is posted of a count: damaged, wrong and returned goods are taken off, never below zero. */
export function acceptedValue(
  countedValue: string,
  discrepancies: readonly RecordedDiscrepancy[],
): string {
  const accepted = subtractDecimal(countedValue, sumOf(discrepancies.filter(isRemovedFromCount)));
  return compareDecimal(accepted, '0') < 0 ? '0' : plainString(parseDecimal(accepted));
}

/** The excess on record that is posted with the count. */
function postedExcessValue(discrepancies: readonly RecordedDiscrepancy[]): string {
  return sumOf(
    discrepancies.filter((entry) => entry.kind === 'excess' && !isRemovedFromCount(entry)),
  );
}

/** What is claimed from the supplier as missing. */
export function claimedShortageValue(discrepancies: readonly RecordedDiscrepancy[]): string {
  return sumOf(
    discrepancies.filter(({ kind, disposition }) => kind === 'short' && disposition === 'claim'),
  );
}

/** What is claimed of the goods that came: damaged, wrong or too many. */
export function claimedArrivalsValue(discrepancies: readonly RecordedDiscrepancy[]): string {
  return sumOf(
    discrepancies.filter(({ kind, disposition }) => kind !== 'short' && disposition === 'claim'),
  );
}

/** Mirrors `dueQuantity` in domain/line-difference.ts. */
export function dueValue(expected: Quantity, open: Quantity): string {
  return smallerOf(expected.value, open.value);
}

/** An order line's count over all its lots, with what is recorded about it. */
interface RecordedCount {
  expectedQuantity: Quantity;
  countedValue: string;
  discrepancies: readonly RecordedDiscrepancy[];
}

/** The same, with what is open on the order line. */
interface CountOfDue extends RecordedCount {
  openQuantity: Quantity;
}

function smallerOf(one: string, other: string): string {
  return plainString(ExactDecimal.min(parseDecimal(one), parseDecimal(other)));
}

function neverNegative(quantity: string): string {
  return plainString(ExactDecimal.max(0, parseDecimal(quantity)));
}

type CountOfLots = Pick<RecordedCount, 'countedValue' | 'discrepancies'>;

/** Mirrors `recordedExcess` in domain/accepted-quantity.ts. */
export function recordedExcessValue(discrepancies: readonly RecordedDiscrepancy[]): string {
  return sumOf(discrepancies.filter(({ kind }) => kind === 'excess'));
}

/** Mirrors `recordableExcess` in domain/line-difference.ts. */
export function recordableExcessValue(due: string, count: CountOfLots): string {
  return neverNegative(subtractDecimal(usableQuantity(count), due));
}

/** Mirrors `usableQuantity` in domain/line-difference.ts. */
function usableQuantity({ countedValue, discrepancies }: CountOfLots): string {
  return neverNegative(subtractDecimal(countedValue, damagedOrWrongValue(discrepancies)));
}

/** What is judged of an order line, over all its lots, besides its count alone. */
interface JudgedCount extends CountOfDue {
  countResult: ReturnType<typeof toleranceResult>;
  closedBefore: ClosedBefore | null;
}

/** Mirrors `lostOfDue` in domain/receipt-tolerance.ts. */
export function lostOfDueValue(count: CountOfDue): string {
  const { expectedQuantity, openQuantity, countedValue, discrepancies } = count;
  const due = dueValue(expectedQuantity, openQuantity);
  const arrivedOfDue = smallerOf(due, addDecimal(countedValue, keptOpenValue(discrepancies)));
  return addDecimal(subtractDecimal(due, arrivedOfDue), damagedOrWrongValue(discrepancies));
}

/** Mirrors `checkUsableTolerance` in domain/receipt-tolerance.ts. */
export function isUsableTooLittle(count: CountOfDue): boolean {
  const { expectedQuantity, openQuantity } = count;
  const due = dueValue(expectedQuantity, openQuantity);
  const usable = subtractDecimal(due, lostOfDueValue(count));
  return toleranceResult({ value: due, unit: expectedQuantity.unit }, usable) === 'under';
}

/** What this goods receipt leaves short for good: neither counted nor kept open. */
export function closingValue({
  countedValue,
  discrepancies,
  expectedQuantity,
}: RecordedCount): string {
  const arrivedOrKeptOpen = addDecimal(countedValue, keptOpenValue(discrepancies));
  return neverNegative(subtractDecimal(expectedQuantity.value, arrivedOrKeptOpen));
}

/** What this goods receipt loses: short for good, damaged and wrong. */
function lostNowValue(count: RecordedCount): string {
  return addDecimal(closingValue(count), damagedOrWrongValue(count.discrepancies));
}

/** Mirrors `lossAsShortage` in domain/receipt-tolerance.ts: all that is lost of a line, over all parts. */
export function lostInAllValue(
  count: RecordedCount,
  { closed, damagedOrWrong }: ClosedBefore,
): string {
  return [closed.value, damagedOrWrong.value, lostNowValue(count)].reduce(addDecimal);
}

/** Mirrors `checkLossTolerance` in domain/receipt-tolerance.ts. */
function isLossTooMuch(count: JudgedCount): boolean {
  const { closedBefore } = count;
  if (closedBefore === null || compareDecimal(lostNowValue(count), '0') === 0) return false;
  const { declared } = closedBefore;
  const left = subtractDecimal(declared.value, lostInAllValue(count, closedBefore));
  return toleranceResult(declared, left) === 'under';
}

/**
 * Mirrors `checkLineTolerance` of the server: a count beyond the tolerance needs a second person, and
 * so does too much that is short, damaged or wrong, on this goods receipt or over all parts. A count
 * that is not a number yet is judged once it is one, as in `partToleranceResult`.
 */
export function needsSecondPerson(count: JudgedCount): boolean {
  if (count.countResult !== 'within') return true;
  if (!isNumber(count.countedValue)) return false;
  return isUsableTooLittle(count) || isLossTooMuch(count);
}

/** Mirrors `unclaimedDue` in domain/line-difference.ts. */
export function unclaimedDueValue(
  due: string,
  order: { open: string; openClaims: string },
): string {
  return smallerOf(due, neverNegative(subtractDecimal(order.open, order.openClaims)));
}

/** Mirrors `claimableShortage` in domain/line-difference.ts. */
export function claimableShortageValue(due: string, count: CountOfLots): string {
  const { discrepancies } = count;
  const missing = subtractDecimal(due, usableQuantity(count));
  const claimedDamagedOrWrong = sumOf(
    discrepancies.filter((entry) => isDamagedOrWrong(entry) && entry.disposition === 'claim'),
  );
  const keptOpenOrClaimed = addDecimal(keptOpenValue(discrepancies), claimedDamagedOrWrong);
  return neverNegative(subtractDecimal(missing, keptOpenOrClaimed));
}

/**
 * What is accepted above the expected or the open quantity, whichever is smaller, and not yet
 * recorded as excess. Zero or less when nothing is left. No tolerance is applied: the review offers
 * to record every difference, and the confirm decides which it refuses.
 */
export function unrecordedExcess(count: CountOfDue): string {
  const { expectedQuantity, openQuantity, countedValue, discrepancies } = count;
  const due = dueValue(expectedQuantity, openQuantity);
  const tooMuch = subtractDecimal(acceptedValue(countedValue, discrepancies), due);
  return subtractDecimal(tooMuch, postedExcessValue(discrepancies));
}

/**
 * What is missing of the expected quantity and not yet recorded as short. Zero or less when nothing
 * is left. It is compared with the count, because damaged and wrong goods came and have an entry of
 * their own. An entry that accepts more than is missing is out of date and covers nothing: goods
 * came on another goods receipt since.
 */
export function unrecordedShortage(count: RecordedCount): string {
  const { expectedQuantity, countedValue, discrepancies } = count;
  const missing = subtractDecimal(expectedQuantity.value, countedValue);
  const isOutOfDate = ({ disposition, quantity }: RecordedDiscrepancy) =>
    disposition === 'accept' && compareDecimal(quantity.value, missing) > 0;
  const shorts = discrepancies.filter((entry) => entry.kind === 'short' && !isOutOfDate(entry));
  return subtractDecimal(missing, sumOf(shorts));
}
