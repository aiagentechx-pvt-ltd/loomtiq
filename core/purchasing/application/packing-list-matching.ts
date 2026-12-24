import {
  entryDecimalsErrors,
  inventoryCommandMessages,
  packingListErrors,
  purchasingCommandErrors,
  type PackingListRow,
} from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import type { NamedRecord } from './ports';
import {
  quantityUnitPrecisionIssue,
  unitNotMappedMessage,
  type EntryLimitUnit,
} from './quantity-decimals';

type PackingListIssue = PackingListRow['issues'][number];

/** One open purchase-order line the preview may match a package row to. */
export interface MatchableOpenLine {
  readonly purchaseOrderLineId: string;
  readonly purchaseOrderNumber: string;
  readonly lineNumber: number;
  readonly itemCode: string;
  readonly orderedUnit: string;
  readonly openQuantityValue: string;
  readonly alreadyDeclaredValue: string;
  readonly unitDecimals: number;
  /** False when the line's unit is missing or retired; matching rows get unit_unknown. */
  readonly orderedUnitKnown: boolean;
}

interface MatchablePackageRow {
  readonly purchaseOrderNumber: string | null;
  readonly purchaseOrderLineNumber: number | null;
  readonly itemCode: string | null;
  readonly quantityValue: string | null;
  readonly unit: string | null;
}

interface MatchedPackageRow {
  readonly purchaseOrderLineId: string | null;
  readonly orderedUnit: string | null;
  readonly unitDecimals: number | null;
  readonly issues: PackingListIssue[];
}

interface MatchPackageRowInput {
  readonly row: MatchablePackageRow;
  readonly openLines: readonly MatchableOpenLine[];
  readonly units: ReadonlyMap<string, EntryLimitUnit>;
  readonly itemsByCode: readonly NamedRecord[];
}

/** One packing-list preview issue from a contract error. */
export const issueOf = (args: {
  error: { code: string; message: string };
  field: string | null;
  value: string | null;
  detail?: string;
}): PackingListIssue => ({
  code: args.error.code,
  field: args.field,
  message: args.detail ?? args.error.message,
  value: args.value,
});

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const refused = (issues: PackingListIssue[]): MatchedPackageRow => ({
  purchaseOrderLineId: null,
  orderedUnit: null,
  unitDecimals: null,
  issues,
});
const matchedOf = (line: MatchableOpenLine, issues: PackingListIssue[]): MatchedPackageRow => ({
  purchaseOrderLineId: line.purchaseOrderLineId,
  orderedUnit: line.orderedUnit,
  unitDecimals: line.orderedUnitKnown ? line.unitDecimals : null,
  issues,
});

function findMatchingLine(
  input: MatchPackageRowInput,
): MatchedPackageRow & { matched?: MatchableOpenLine } {
  const { row, openLines, itemsByCode } = input;
  if (row.purchaseOrderNumber === null || row.itemCode === null) return refused([]);
  const item = itemsByCode.find((c) => same(c.code, row.itemCode ?? ''));
  const ofOrder = openLines.filter((l) =>
    same(l.purchaseOrderNumber, row.purchaseOrderNumber ?? ''),
  );
  if (row.purchaseOrderLineNumber !== null) {
    const matched = ofOrder.find((l) => l.lineNumber === row.purchaseOrderLineNumber);
    if (!matched) {
      return refused([
        issueOf({
          error: packingListErrors.lineNotOpen,
          field: 'purchaseOrderLineNumber',
          value: String(row.purchaseOrderLineNumber),
        }),
      ]);
    }
    if (!item || !same(matched.itemCode, item.code)) {
      return refused([
        issueOf({
          error: packingListErrors.itemMismatch,
          field: 'itemCode',
          value: row.itemCode,
        }),
      ]);
    }
    return { ...matchedOf(matched, []), matched };
  }
  const ofItem = ofOrder.filter((l) => item !== undefined && same(l.itemCode, item.code));
  if (ofItem.length === 0) {
    return refused([
      issueOf({
        error: packingListErrors.lineNotOpen,
        field: 'itemCode',
        value: row.itemCode,
      }),
    ]);
  }
  if (ofItem.length > 1) {
    return refused([
      issueOf({
        error: packingListErrors.lineAmbiguous,
        field: 'purchaseOrderLineNumber',
        value: ofItem.map((l) => `${l.purchaseOrderNumber} line ${l.lineNumber}`).join(', '),
      }),
    ]);
  }
  const matched = ofItem[0];
  if (!matched) return refused([]);
  return { ...matchedOf(matched, []), matched };
}

function unitIssues(
  row: MatchablePackageRow,
  matched: MatchableOpenLine,
  units: ReadonlyMap<string, EntryLimitUnit>,
): PackingListIssue[] {
  if (row.unit === null || row.quantityValue === null) return [];
  const unit = units.get(row.unit);
  const precision = quantityUnitPrecisionIssue({ value: row.quantityValue, unit: row.unit }, unit);
  if (!matched.orderedUnitKnown || precision === 'unknown') {
    return [
      issueOf({ error: purchasingCommandErrors.unitUnknown, field: 'unit', value: row.unit }),
    ];
  }
  if (!same(row.unit, matched.orderedUnit)) {
    return [
      issueOf({
        error: purchasingCommandErrors.unitNotAllowed,
        field: 'unit',
        value: row.unit,
        detail: `${purchasingCommandErrors.unitNotAllowed.message} (${row.unit} on the row, ${matched.orderedUnit} on the line)`,
      }),
    ];
  }
  if (precision === 'notMapped') {
    return [
      issueOf({
        error: entryDecimalsErrors.unitNotMapped,
        field: 'unit',
        value: row.unit,
        detail: unitNotMappedMessage(row.unit),
      }),
    ];
  }
  if (precision === 'tooPrecise' && unit !== undefined) {
    return [
      issueOf({
        error: purchasingCommandErrors.tooManyDecimals,
        field: 'quantity',
        value: row.quantityValue,
        detail: `${purchasingCommandErrors.tooManyDecimals.message} (${row.quantityValue}, at most ${unit.decimals} decimals)`,
      }),
    ];
  }
  if (compareDecimal(row.quantityValue, '0') <= 0) {
    return [
      {
        code: 'invalid',
        field: 'quantity',
        message: inventoryCommandMessages.quantityPositive,
        value: row.quantityValue,
      },
    ];
  }
  return [];
}

function checkUnitAndDecimals(
  row: MatchablePackageRow,
  matched: MatchableOpenLine,
  units: ReadonlyMap<string, EntryLimitUnit>,
): MatchedPackageRow {
  const issues = unitIssues(row, matched, units);
  const unit = row.unit === null ? undefined : units.get(row.unit);
  return {
    purchaseOrderLineId: matched.purchaseOrderLineId,
    orderedUnit: matched.orderedUnit,
    unitDecimals:
      issues.some((i) => i.code === purchasingCommandErrors.unitUnknown.code) ||
      !matched.orderedUnitKnown
        ? null
        : (unit?.decimals ?? matched.unitDecimals),
    issues,
  };
}

/** Match one package row to open lines already loaded for this preview (Q11). */
export function matchPackageRow(input: MatchPackageRowInput): MatchedPackageRow {
  const found = findMatchingLine(input);
  if (found.matched === undefined) {
    return {
      purchaseOrderLineId: found.purchaseOrderLineId,
      orderedUnit: found.orderedUnit,
      unitDecimals: found.unitDecimals,
      issues: found.issues,
    };
  }
  return checkUnitAndDecimals(input.row, found.matched, input.units);
}
