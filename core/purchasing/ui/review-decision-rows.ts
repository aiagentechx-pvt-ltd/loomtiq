import { unpostedDiscrepancyKinds, type PackageIssue, type Quantity } from '@loomtiq/contracts';
import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { DiscrepancyDraft } from './discrepancy-form';
import { isBeyondTolerance, type ReceivedPackageRow } from './package-weight-row';
import type { ReceivingLineState } from './receiving-line';
import { quantityDifference } from './receiving-tolerance';

export type DiscrepancyKind = DiscrepancyDraft['kind'];
export type DiscrepancyDisposition = DiscrepancyDraft['disposition'];

/** The choices a clerk is offered, in the order the mockup lists them. */
export const allDecisions = [
  'claim',
  'accept',
  'inspect',
  'return',
] as const satisfies readonly DiscrepancyDisposition[];

/** Goods that are damaged or the wrong item are never posted, so they cannot be allowed. */
function canAllow(kind: DiscrepancyKind): boolean {
  return !unpostedDiscrepancyKinds.some((unposted) => unposted === kind);
}

/** The decisions one kind of discrepancy may take. */
export function decisionsFor(kind: DiscrepancyKind): DiscrepancyDisposition[] {
  return allDecisions.filter((disposition) => disposition !== 'accept' || canAllow(kind));
}

type RowLine = Pick<
  ReceivingLineState,
  'purchaseOrderLineId' | 'item' | 'lineNumber' | 'variantLabel'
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

/** A line whose count differs from the expected quantity and has no discrepancy yet. */
export interface UnresolvedCountRow {
  type: 'count';
  key: string;
  line: RowLine;
  direction: 'short' | 'excess';
  supplier: Quantity;
  actual: Quantity;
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

function discrepancyRows(line: ReceivingLineState): DiscrepancyDecisionRow[] {
  const actual = { value: line.countedValue.trim(), unit: line.expectedQuantity.unit };
  return line.discrepancies.map((discrepancy, index): DiscrepancyDecisionRow => ({
    type: 'discrepancy',
    key: `${line.purchaseOrderLineId}:${index}`,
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
    choices: decisionsFor(discrepancy.kind),
  }));
}

function unresolvedCountRow(line: ReceivingLineState): UnresolvedCountRow | null {
  const counted = line.countedValue.trim();
  if (quantityDifference(line.expectedQuantity, counted) === null) return null;
  const order = compareDecimal(counted, line.expectedQuantity.value);
  if (order === 0) return null;
  const direction = order < 0 ? 'short' : 'excess';
  if (line.discrepancies.some((discrepancy) => discrepancy.kind === direction)) return null;
  const { unit } = line.expectedQuantity;
  return {
    type: 'count',
    key: `${line.purchaseOrderLineId}:count`,
    line,
    direction,
    supplier: line.expectedQuantity,
    actual: { value: counted, unit },
    variance: { value: subtractDecimal(counted, line.expectedQuantity.value), unit },
  };
}

function lineRows(line: ReceivingLineState): DecisionRow[] {
  const unresolved = unresolvedCountRow(line);
  return unresolved ? [...discrepancyRows(line), unresolved] : discrepancyRows(line);
}

/**
 * What the review shows, from the lines as edited, the packages read and the issues flagged on
 * them: each discrepancy, each count that differs with none recorded, and the findings, which ask no
 * decision: each package weighed beyond tolerance and each issue flagged.
 */
export function decisionRows(
  lines: readonly ReceivingLineState[],
  packages: readonly ReceivedPackageRow[],
  issues: readonly PackageIssue[],
): DecisionRow[] {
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
  return [...lines.flatMap(lineRows), ...weights, ...flagged];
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
      index === discrepancyIndex && decisionsFor(discrepancy.kind).includes(disposition)
        ? { ...discrepancy, disposition }
        : discrepancy,
    ),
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
