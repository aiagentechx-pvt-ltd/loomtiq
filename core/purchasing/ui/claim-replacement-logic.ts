import {
  openSupplierClaimStatuses,
  inventoryReadLimits,
  type SupplierClaim,
} from '@loomtiq/contracts';
import {
  addDecimal,
  compareDecimal,
  parseDecimal,
  plainString,
  subtractDecimal,
} from '@loomtiq/decimal';
import type { DiscrepancyDraft } from './discrepancy-form';
import type { ReceivingLineState } from './receiving-line';
import { isNumber, sumOfCounts } from './receiving-lots';
import {
  claimableShortageValue,
  claimedShortageValue,
  dueValue,
  unclaimedDueValue,
} from './recorded-discrepancies';
import type { SupplierClaimsApi } from './supplier-claims-api';

const EXCESS = 'excess';
const NOTHING = '0';

/** The open claims of a supplier that goods can settle: nothing is owed for goods that were too many. */
export async function readReplaceableClaims(
  api: Pick<SupplierClaimsApi, 'claims'>,
  supplierId: string,
): Promise<SupplierClaim[]> {
  const claims: SupplierClaim[] = [];
  let pageToken: string | undefined;
  do {
    const page = await api.claims({
      statuses: [...openSupplierClaimStatuses],
      supplierId,
      pageSize: inventoryReadLimits.pageSizeMax,
      ...(pageToken === undefined ? {} : { pageToken }),
    });
    claims.push(...page.rows.filter(({ kind }) => kind !== EXCESS));
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken !== undefined);
  return claims;
}

/** The line with this much typed for a claim; an emptied field takes the claim off the line. */
export function withReplacement(
  line: ReceivingLineState,
  claimId: string,
  quantityValue: string,
): ReceivingLineState {
  const typed = { claimId, quantityValue };
  const isNamed = line.replacesClaims.some((replaced) => replaced.claimId === claimId);
  const replacesClaims = isNamed
    ? line.replacesClaims.map((replaced) => (replaced.claimId === claimId ? typed : replaced))
    : [...line.replacesClaims, typed];
  return {
    ...line,
    replacesClaims: replacesClaims.filter((replaced) => replaced.quantityValue.trim() !== ''),
  };
}

/** True when confirming these lines settles a claim, which takes the approval right. */
export function settlesClaims(lines: readonly ReceivingLineState[]): boolean {
  return lines.some((line) => line.replacesClaims.length > 0);
}

/** What the confirm leaves open of the earlier claims, once it has settled those these goods replace. */
function openAfterConfirm(lots: readonly ReceivingLineState[]): string {
  const open = (lots[0]?.openClaims ?? []).map(({ openQuantity }) => openQuantity.value);
  const replaced = lots
    .flatMap((lot) => lot.replacesClaims)
    .map(({ quantityValue }) => quantityValue.trim())
    .filter(isNumber);
  return subtractDecimal(open.reduce(addDecimal, NOTHING), replaced.reduce(addDecimal, NOTHING));
}

/**
 * What can still be claimed as short of an order line, over all its lots: what is missing, less what
 * its earlier claims still ask for and what the lots claim already. Below zero when they claim too
 * much; null while a count is no number.
 */
function claimableLeft(lots: readonly ReceivingLineState[]): string | null {
  const [line] = lots;
  const countedValue = sumOfCounts(lots.map((lot) => lot.countedValue));
  if (!line || !isNumber(countedValue)) return null;
  const { expectedQuantity, openQuantity } = line;
  const discrepancies = lots.flatMap((lot) => lot.discrepancies);
  const unclaimed = unclaimedDueValue(dueValue(expectedQuantity, openQuantity), {
    open: openQuantity.value,
    openClaims: openAfterConfirm(lots),
  });
  return subtractDecimal(
    claimableShortageValue(unclaimed, { countedValue, discrepancies }),
    claimedShortageValue(discrepancies),
  );
}

/** The same as the page shows it, never below zero. */
export function claimableShort(lots: readonly ReceivingLineState[]): string | null {
  const left = claimableLeft(lots);
  if (left === null) return null;
  return compareDecimal(left, NOTHING) < 0 ? NOTHING : plainString(parseDecimal(left));
}

/** True when the lots claim more as short than is missing and not asked for by an earlier claim. */
export function claimsMoreThanMissing(lots: readonly ReceivingLineState[]): boolean {
  const left = claimableLeft(lots);
  return left !== null && compareDecimal(left, NOTHING) < 0;
}

/** What can still be claimed, when this new entry asks for more because of earlier claims; else null. */
export function claimLimitPassedBy(
  entry: DiscrepancyDraft,
  line: ReceivingLineState,
  lots: readonly ReceivingLineState[],
): string | null {
  if (line.openClaims.length === 0 || entry.kind !== 'short' || entry.disposition !== 'claim') {
    return null;
  }
  const withEntry = lots.map((lot) =>
    lot === line ? { ...lot, discrepancies: [...lot.discrepancies, entry] } : lot,
  );
  return claimsMoreThanMissing(withEntry) ? claimableShort(lots) : null;
}
