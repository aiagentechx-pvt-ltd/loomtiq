import { unpostedDiscrepancyKinds } from '@loomtiq/contracts';
import { ExactDecimal, parseDecimal, plainString } from '@loomtiq/decimal';

export interface DiscrepancyLine {
  kind: string;
  quantity: string;
  disposition: string;
}

const removedDispositions: readonly string[] = ['return', 'claim'];

/** Damaged goods and goods of another item: they came, but not as what was ordered. */
function isDamagedOrWrong({ kind }: DiscrepancyLine): boolean {
  return unpostedDiscrepancyKinds.some((unposted) => unposted === kind);
}

/** A short discrepancy is goods that never arrived, so they are not in the counted quantity. */
function isRemoved(discrepancy: DiscrepancyLine): boolean {
  if (discrepancy.kind === 'short') {
    return false;
  }
  return isDamagedOrWrong(discrepancy) || removedDispositions.includes(discrepancy.disposition);
}

function sumOf(discrepancies: readonly DiscrepancyLine[]) {
  return discrepancies.reduce(
    (total, discrepancy) => total.plus(parseDecimal(discrepancy.quantity)),
    new ExactDecimal(0),
  );
}

function removedQuantity(discrepancies: readonly DiscrepancyLine[]) {
  return sumOf(discrepancies.filter(isRemoved));
}

/** The goods on record as excess that are posted all the same: accepted, or kept for inspection. */
export function postedExcess(discrepancies: readonly DiscrepancyLine[]): string {
  return plainString(
    sumOf(discrepancies.filter((entry) => entry.kind === 'excess' && !isRemoved(entry))),
  );
}

/** The goods on record as excess that are not posted: sent back or claimed. */
export function removedExcess(discrepancies: readonly DiscrepancyLine[]): string {
  return plainString(
    sumOf(discrepancies.filter((entry) => entry.kind === 'excess' && isRemoved(entry))),
  );
}

/** The damaged and wrong goods, whatever is decided about them. */
export function damagedOrWrongGoods(discrepancies: readonly DiscrepancyLine[]): string {
  return plainString(sumOf(discrepancies.filter(isDamagedOrWrong)));
}

/** The damaged and wrong goods that the supplier is asked for. */
export function claimedDamagedOrWrongGoods(discrepancies: readonly DiscrepancyLine[]): string {
  return damagedOrWrongGoods(discrepancies.filter(({ disposition }) => disposition === 'claim'));
}

/** The missing goods that the supplier is asked for. */
export function claimedShortage(discrepancies: readonly DiscrepancyLine[]): string {
  return plainString(
    sumOf(discrepancies.filter((entry) => entry.kind === 'short' && entry.disposition === 'claim')),
  );
}

/** The goods that came and that the supplier is asked to answer for: damaged, wrong or too many. */
export function claimedArrivals(discrepancies: readonly DiscrepancyLine[]): string {
  return plainString(
    sumOf(discrepancies.filter((entry) => entry.kind !== 'short' && entry.disposition === 'claim')),
  );
}

/** True when the discrepancies take off more goods than were counted. */
export function takesOffMoreThanCounted(
  counted: string,
  discrepancies: readonly DiscrepancyLine[],
): boolean {
  return removedQuantity(discrepancies).gt(parseDecimal(counted));
}

/**
 * The counted quantity less the goods that are damaged, wrong, or excess and returned or claimed.
 * Short goods never reached the count, so nothing is taken off for them. Never below zero.
 */
export function acceptedQuantity(
  counted: string,
  discrepancies: readonly DiscrepancyLine[],
): string {
  const remaining = parseDecimal(counted).minus(removedQuantity(discrepancies));
  return plainString(remaining.isNegative() ? new ExactDecimal(0) : remaining);
}
