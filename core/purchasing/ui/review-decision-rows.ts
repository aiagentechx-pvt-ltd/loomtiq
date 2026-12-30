import {
  keepOpenDisposition,
  unpostedDiscrepancyKinds,
  type PackageIssue,
  type Quantity,
} from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import { claimsMoreThanMissing } from './claim-replacement-logic';
import type { DiscrepancyDraft } from './discrepancy-form';
import { isBeyondTolerance, type ReceivedPackageRow } from './package-weight-row';
import type { ReceivingLineState } from './receiving-line';
import { lotsOfOrderLine, orderLineIdsOf, rowKeyOf, sumOfCounts } from './receiving-lots';
import { unrecordedExcess, unrecordedShortage } from './recorded-discrepancies';
import { keptOpenQuantities, quantityDifference } from './receiving-tolerance';

export type DiscrepancyKind = DiscrepancyDraft['kind'];
export type DiscrepancyDisposition = DiscrepancyDraft['disposition'];

/** The choices a clerk is offered, in the order the mockup lists them. */
const allDecisions = [
  'claim',
  'accept',
  'inspect',
  'return',
  keepOpenDisposition,
] as const satisfies readonly DiscrepancyDisposition[];

/** Goods that are damaged or the wrong item are never posted, so they cannot be allowed. */
function canAllow(kind: DiscrepancyKind): boolean {
  return !unpostedDiscrepancyKinds.some((unposted) => unposted === kind);
}

/**
 * Whether a discrepancy of this kind may take this decision. `decisionsFor` also leaves "Keep open"
 * out when no expected receipt names the line.
 */
function kindTakes(kind: DiscrepancyKind, disposition: DiscrepancyDisposition): boolean {
  if (disposition === 'accept') return canAllow(kind);
  return disposition !== keepOpenDisposition || kind === 'short';
}

/**
 * The decisions a discrepancy is offered. What is missing can only be kept open on a line that an
 * expected receipt names, because that is what goes on expecting it.
 */
export function decisionsFor(discrepancy: {
  kind: DiscrepancyKind;
  hasExpectedReceipt: boolean;
}): DiscrepancyDisposition[] {
  const { kind, hasExpectedReceipt } = discrepancy;
  return allDecisions.filter(
    (disposition) =>
      kindTakes(kind, disposition) && (hasExpectedReceipt || disposition !== keepOpenDisposition),
  );
}

type RowLine = Pick<
  ReceivingLineState,
  'purchaseOrderLineId' | 'item' | 'lineNumber' | 'lotPosition' | 'variantLabel'
>;

/** A discrepancy the clerk records a decision for. */
export interface DiscrepancyDecisionRow {
  type: 'discrepancy';
  key: string;
  line: RowLine;
  /** Its place among the line's discrepancies. */
  index: number;
  issue: DiscrepancyKind;
  supplier: Quantity;
  actual: Quantity;
  /** Signed: negative for short, damaged and wrong item, positive for excess. */
  variance: Quantity;
  photoCount: number;
  note: string | null;
  disposition: DiscrepancyDisposition;
  choices: DiscrepancyDisposition[];
}

/** An order line whose discrepancies do not yet record all that is missing or all that is too much. */
export interface UnresolvedCountRow {
  type: 'count';
  key: string;
  /** The first lot of the order line, which takes the discrepancy. */
  line: RowLine;
  direction: 'short' | 'excess';
  supplier: Quantity;
  actual: Quantity;
  /** What is left to record. Signed: negative for short, positive for excess. */
  variance: Quantity;
}

/** A package weighed beyond tolerance: a finding, with nothing to decide. */
export interface WeightFindingRow {
  type: 'weight';
  key: string;
  package: ReceivedPackageRow;
}

/** An issue flagged on a package: a finding, with nothing to decide. */
export interface PackageIssueRow {
  type: 'packageIssue';
  key: string;
  issue: PackageIssue;
}

export type DecisionRow =
  DiscrepancyDecisionRow | UnresolvedCountRow | WeightFindingRow | PackageIssueRow;

function discrepancyRows(
  line: ReceivingLineState,
  order: { counted: string; lots: readonly ReceivingLineState[]; hasExpectedReceipt: boolean },
): DiscrepancyDecisionRow[] {
  const actual = { value: order.counted, unit: line.expectedQuantity.unit };
  return line.discrepancies.map((discrepancy, index): DiscrepancyDecisionRow => ({
    type: 'discrepancy',
    key: `${rowKeyOf(line)}:${index}`,
    line,
    index,
    issue: discrepancy.kind,
    supplier: line.expectedQuantity,
    actual,
    variance: {
      value: `${discrepancy.kind === 'excess' ? '' : '-'}${discrepancy.quantity.value}`,
      unit: discrepancy.quantity.unit,
    },
    photoCount: discrepancy.photoFileIds.length,
    note: discrepancy.note,
    disposition: discrepancy.disposition,
    choices: decisionsFor({
      kind: discrepancy.kind,
      hasExpectedReceipt: order.hasExpectedReceipt && line.onExpectedReceipt,
    }).filter(
      (choice) =>
        choice !== 'claim' ||
        choice === discrepancy.disposition ||
        canClaim(line, index, order.lots),
    ),
  }));
}

/** False for a shortage that earlier claims, still open, ask for already in full or in part. */
function canClaim(
  line: ReceivingLineState,
  index: number,
  lots: readonly ReceivingLineState[],
): boolean {
  if (line.openClaims.length === 0 || line.discrepancies[index]?.kind !== 'short') return true;
  const claimed = withDisposition(line, index, 'claim');
  const decided = lots.map((lot) => (lot === line ? claimed : lot));
  return !claimsMoreThanMissing(decided);
}

/** What is left to record of an order line's count, over all its lots: too little, too much or both. */
function unresolvedCountRows(
  lots: readonly ReceivingLineState[],
  countedValue: string,
): UnresolvedCountRow[] {
  const [line] = lots;
  if (!line || quantityDifference(line.expectedQuantity, countedValue) === null) return [];
  const { expectedQuantity, openQuantity } = line;
  const { unit } = expectedQuantity;
  const discrepancies = lots.flatMap((lot) => lot.discrepancies);
  const count = { expectedQuantity, openQuantity, countedValue, discrepancies };
  const shortage = unrecordedShortage(count);
  const excess = unrecordedExcess(count);
  const rowOf = (
    direction: UnresolvedCountRow['direction'],
    variance: string,
  ): UnresolvedCountRow => ({
    type: 'count',
    key: `${line.purchaseOrderLineId}:count:${direction}`,
    line,
    direction,
    supplier: expectedQuantity,
    actual: { value: countedValue, unit },
    variance: { value: variance, unit },
  });
  const rows: UnresolvedCountRow[] = [];
  if (compareDecimal(shortage, '0') > 0) rows.push(rowOf('short', `-${shortage}`));
  if (compareDecimal(excess, '0') > 0) rows.push(rowOf('excess', excess));
  return rows;
}

/** The rows of one order line: the discrepancies of each of its lots, then what is left to record. */
function orderLineRows(
  lots: readonly ReceivingLineState[],
  hasExpectedReceipt: boolean,
): DecisionRow[] {
  const counted = sumOfCounts(lots.map(({ countedValue }) => countedValue));
  const decided = lots.flatMap((lot) =>
    discrepancyRows(lot, { counted, lots, hasExpectedReceipt }),
  );
  return [...decided, ...unresolvedCountRows(lots, counted)];
}

/**
 * What the review shows, from the lines as edited, the packages read and the issues flagged on
 * them: each discrepancy, each difference left to record, and the findings, which ask no
 * decision: each package weighed beyond tolerance and each issue flagged.
 */
export function decisionRows(reviewed: {
  lines: readonly ReceivingLineState[];
  packages: readonly ReceivedPackageRow[];
  issues: readonly PackageIssue[];
  hasExpectedReceipt: boolean;
}): DecisionRow[] {
  const { lines, packages, issues, hasExpectedReceipt } = reviewed;
  const weights = packages.filter(isBeyondTolerance).map((row): WeightFindingRow => ({
    type: 'weight',
    key: `package:${row.packageId}`,
    package: row,
  }));
  const flagged = issues.map((issue): PackageIssueRow => ({
    type: 'packageIssue',
    key: `issue:${issue.issueId}`,
    issue,
  }));
  const counted = orderLineIdsOf(lines).flatMap((orderLineId) =>
    orderLineRows(lotsOfOrderLine(lines, orderLineId), hasExpectedReceipt),
  );
  return [...counted, ...weights, ...flagged];
}

/** The line with one discrepancy's decision changed; a decision the kind may not take changes nothing. */
export function withDisposition(
  line: ReceivingLineState,
  discrepancyIndex: number,
  disposition: DiscrepancyDisposition,
): ReceivingLineState {
  return {
    ...line,
    discrepancies: line.discrepancies.map((discrepancy, index) =>
      index === discrepancyIndex && kindTakes(discrepancy.kind, disposition)
        ? { ...discrepancy, disposition }
        : discrepancy,
    ),
  };
}

/** Whether what is missing stays expected (`partial`) or the expected receipt is closed (`full`). */
export type ConfirmMode = 'full' | 'partial';

/** The shortages that the mode decides: those of the lines that the expected receipt names. */
function shortagesOf(lines: readonly ReceivingLineState[]): DiscrepancyDraft[] {
  return lines
    .filter((line) => line.onExpectedReceipt)
    .flatMap((line) => line.discrepancies)
    .filter(({ kind }) => kind === 'short');
}

export function hasShortage(lines: readonly ReceivingLineState[]): boolean {
  return shortagesOf(lines).length > 0;
}

/** The mode the decisions add up to; null when only some of what is missing is kept open. */
export function confirmModeOf(lines: readonly ReceivingLineState[]): ConfirmMode | null {
  const shortages = shortagesOf(lines);
  const keptOpenCount = keptOpenQuantities(shortages).length;
  if (keptOpenCount === 0) return 'full';
  return keptOpenCount === shortages.length ? 'partial' : null;
}

/**
 * The line with its shortages decided as the mode asks; every other decision is left as it was, and
 * so is a line that the expected receipt does not name.
 */
export function withConfirmMode(line: ReceivingLineState, mode: ConfirmMode): ReceivingLineState {
  if (!line.onExpectedReceipt) return line;
  return {
    ...line,
    discrepancies: line.discrepancies.map((discrepancy) => {
      if (discrepancy.kind !== 'short') return discrepancy;
      if (mode === 'partial') return { ...discrepancy, disposition: keepOpenDisposition };
      return discrepancy.disposition === keepOpenDisposition
        ? { ...discrepancy, disposition: 'claim' }
        : discrepancy;
    }),
  };
}

/** The selected discrepancy rows a bulk decision reaches, and the ones its kind forbids. */
export function planBulkDecision(
  rows: readonly DecisionRow[],
  selectedKeys: ReadonlySet<string>,
  disposition: DiscrepancyDisposition,
): { apply: DiscrepancyDecisionRow[]; skipped: DiscrepancyDecisionRow[] } {
  const selected = rows.filter(
    (row): row is DiscrepancyDecisionRow => row.type === 'discrepancy' && selectedKeys.has(row.key),
  );
  return {
    apply: selected.filter((row) => row.choices.includes(disposition)),
    skipped: selected.filter((row) => !row.choices.includes(disposition)),
  };
}
