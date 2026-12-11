import {
  inventoryCommandMessages,
  packingListErrors,
  purchasingCommandErrors,
  purchasingMessages,
  type PackingListPreview,
  type PackingListRow,
  type StockAttribute,
} from '@loomtiq/contracts';
import { addDecimal, compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import type { MappedRow } from '@loomtiq/migration';
import { assertPackageWeights, type DeclaredPackageInput } from './declared-package-check';
import { beyondToleranceDetail } from './declared-quantity-check';
import { PurchasingRefusal } from './errors';
import { issueOf, type MatchableOpenLine } from './packing-list-matching';
import type { PurchasingPorts, UnitRecord } from './ports';
import { quantityUnitPrecisionIssue } from './quantity-decimals';

type PackingListIssue = PackingListRow['issues'][number];

function quantityOf(value: string, unit: string) {
  return { value: plainString(parseDecimal(value)), unit };
}

function refusalIssue(error: unknown, field: string, value: string | null): PackingListIssue {
  if (!(error instanceof PurchasingRefusal)) throw error;
  const [first] = error.fields ?? [];
  return {
    code: error.refusalCode,
    field,
    message: first?.message ?? error.contractMessage,
    value,
  };
}

function weightOf(
  values: MappedRow['values'],
  field: 'netWeight' | 'grossWeight',
): { value: string; unit: string } | null | 'unit_missing' {
  const value = values[field];
  if (value === undefined) return null;
  const unit = values['weightUnit'];
  if (unit === undefined || unit.trim() === '') return 'unit_missing';
  return { value, unit };
}

function packageFromMapped(args: {
  mapped: MappedRow;
  typeKey: string;
  orderedUnit: string;
}): DeclaredPackageInput | { missingWeightUnit: 'netWeight' | 'grossWeight' } {
  const net = weightOf(args.mapped.values, 'netWeight');
  if (net === 'unit_missing') return { missingWeightUnit: 'netWeight' };
  const gross = weightOf(args.mapped.values, 'grossWeight');
  if (gross === 'unit_missing') return { missingWeightUnit: 'grossWeight' };
  return {
    label: args.mapped.values['packageNumber'] ?? '',
    typeKey: args.typeKey,
    quantity: {
      value: args.mapped.values['quantity'] ?? '0',
      unit: args.orderedUnit,
    },
    netWeight: net,
    grossWeight: gross,
    attributes: [] as StockAttribute[],
  };
}

function weightValueIssues(
  pkg: DeclaredPackageInput,
  units: ReadonlyMap<string, UnitRecord>,
): PackingListIssue[] {
  const issues: PackingListIssue[] = [];
  for (const field of ['netWeight', 'grossWeight'] as const) {
    const weight = pkg[field];
    if (weight === null) continue;
    const unit = units.get(weight.unit);
    const precision = quantityUnitPrecisionIssue(weight, unit);
    if (precision === 'unknown') {
      issues.push(
        issueOf({
          error: purchasingCommandErrors.unitUnknown,
          field: 'weightUnit',
          value: weight.unit,
        }),
      );
      continue;
    }
    if (precision === 'tooPrecise' && unit !== undefined) {
      issues.push(
        issueOf({
          error: purchasingCommandErrors.tooManyDecimals,
          field,
          value: weight.value,
          detail: `${purchasingCommandErrors.tooManyDecimals.message} (${weight.value}, at most ${unit.decimals} decimals)`,
        }),
      );
      continue;
    }
    if (compareDecimal(weight.value, '0') <= 0) {
      issues.push({
        code: 'invalid',
        field,
        message: inventoryCommandMessages.quantityPositive,
        value: weight.value,
      });
    }
  }
  return issues;
}

function weightMassIssue(
  error: PurchasingRefusal,
  mapped: MappedRow,
  pkg: DeclaredPackageInput,
): PackingListIssue {
  if (error.refusalCode === purchasingCommandErrors.grossBelowNet.code) {
    return refusalIssue(error, 'grossWeight', mapped.values['grossWeight'] ?? null);
  }
  const path = error.fields?.[0]?.field ?? '';
  const weightField = path.endsWith('.netWeight') ? 'netWeight' : 'grossWeight';
  const weight = pkg[weightField];
  return refusalIssue(error, 'weightUnit', weight?.unit ?? mapped.values['weightUnit'] ?? null);
}

function packageFieldIssues(args: {
  mapped: MappedRow;
  row: PackingListRow;
  ports: Pick<PurchasingPorts, 'packageTypes'>;
  units: ReadonlyMap<string, UnitRecord>;
}): PackingListIssue[] {
  const issues: PackingListIssue[] = [];
  const typeKey = args.mapped.values['packageType'];
  if (typeKey === undefined) return issues;
  const knownTypes = new Set(args.ports.packageTypes().map((type) => type.typeKey));
  if (!knownTypes.has(typeKey)) {
    issues.push(
      issueOf({
        error: purchasingCommandErrors.packageTypeUnknown,
        field: 'packageType',
        value: typeKey,
        detail: `${purchasingCommandErrors.packageTypeUnknown.message} (${args.mapped.values['packageNumber'] ?? ''}, ${typeKey})`,
      }),
    );
    return issues;
  }
  const orderedUnit = args.row.quantity?.unit ?? args.mapped.values['unit'];
  if (orderedUnit === undefined) return issues;
  const built = packageFromMapped({ mapped: args.mapped, typeKey, orderedUnit });
  if ('missingWeightUnit' in built) {
    issues.push(
      issueOf({
        error: packingListErrors.weightUnitMissing,
        field: built.missingWeightUnit,
        value: args.mapped.values[built.missingWeightUnit] ?? null,
      }),
    );
    return issues;
  }
  const valueIssues = weightValueIssues(built, args.units);
  if (valueIssues.length > 0) return valueIssues;
  try {
    assertPackageWeights(args.units, 'package', built);
  } catch (error) {
    if (!(error instanceof PurchasingRefusal)) throw error;
    issues.push(weightMassIssue(error, args.mapped, built));
  }
  return issues;
}

function repeatedPackageNumberIssues(
  rows: readonly PackingListRow[],
): Map<number, PackingListIssue> {
  const issues = new Map<number, PackingListIssue>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.packageNumber === null || row.packageNumber.trim() === '') continue;
    if (seen.has(row.packageNumber)) {
      issues.set(row.rowNumber, {
        code: 'invalid',
        field: 'packageNumber',
        message: purchasingMessages.packageNumberRepeated,
        value: row.packageNumber,
      });
      continue;
    }
    seen.add(row.packageNumber);
  }
  return issues;
}

function toleranceIssues(args: {
  rows: readonly PackingListRow[];
  openLines: readonly MatchableOpenLine[];
}): Map<number, PackingListIssue> {
  const byLine = new Map<string, PackingListRow[]>();
  for (const row of args.rows) {
    if (row.purchaseOrderLineId === null || row.quantity === null) continue;
    byLine.set(row.purchaseOrderLineId, [...(byLine.get(row.purchaseOrderLineId) ?? []), row]);
  }
  const issues = new Map<number, PackingListIssue>();
  for (const [lineId, group] of byLine) {
    const open = args.openLines.find((line) => line.purchaseOrderLineId === lineId);
    if (open === undefined) continue;
    const total = group.reduce((sum, row) => addDecimal(sum, row.quantity?.value ?? '0'), '0');
    const detail = beyondToleranceDetail(
      { purchaseOrderLineId: lineId, quantity: { value: total, unit: open.orderedUnit } },
      open.openQuantityValue,
      open.alreadyDeclaredValue,
    );
    if (detail === null) continue;
    for (const row of group) {
      issues.set(
        row.rowNumber,
        issueOf({
          error: purchasingCommandErrors.declaredBeyondTolerance,
          field: 'quantity',
          value: row.quantity?.value ?? null,
          detail: `${purchasingCommandErrors.declaredBeyondTolerance.message} (${detail})`,
        }),
      );
    }
  }
  return issues;
}

function withIssues(row: PackingListRow, extra: readonly PackingListIssue[]): PackingListRow {
  if (extra.length === 0) return row;
  return {
    ...row,
    purchaseOrderLineId: null,
    quantity: null,
    unitDecimals: null,
    outcome: 'refused',
    issues: [...row.issues, ...extra],
  };
}

function readyForChecks(row: PackingListRow): boolean {
  return row.outcome === 'ready' && row.purchaseOrderLineId !== null && row.quantity !== null;
}

/** Preview line totals from rows that were ready before package and tolerance checks. */
export function packingListPreviewLines(args: {
  readonly readyRows: readonly PackingListRow[];
  readonly openLines: readonly MatchableOpenLine[];
}): PackingListPreview['lines'] {
  const byLine = new Map<string, PackingListRow[]>();
  for (const row of args.readyRows) {
    if (row.purchaseOrderLineId === null) continue;
    byLine.set(row.purchaseOrderLineId, [...(byLine.get(row.purchaseOrderLineId) ?? []), row]);
  }
  return [...byLine.entries()].map(([lineId, group]) => {
    const open = args.openLines.find((line) => line.purchaseOrderLineId === lineId);
    if (open === undefined) throw new Error(`Ready row named unknown open line ${lineId}.`);
    const total = group.reduce((sum, row) => addDecimal(sum, row.quantity?.value ?? '0'), '0');
    return {
      purchaseOrderLineId: lineId,
      purchaseOrderNumber: open.purchaseOrderNumber,
      lineNumber: open.lineNumber,
      quantity: quantityOf(total, open.orderedUnit),
      packageCount: group.length,
      openQuantity: quantityOf(open.openQuantityValue, open.orderedUnit),
      alreadyDeclared: quantityOf(open.alreadyDeclaredValue, open.orderedUnit),
    };
  });
}

/**
 * Package type, weights, unique package numbers and line tolerance on matched preview rows. Reuses
 * the save weight and tolerance checks. Attributes are PUR-T10c2 (stop rule).
 */
export function checkPackingListPackageRows(args: {
  readonly rows: readonly PackingListRow[];
  readonly mapped: readonly MappedRow[];
  readonly openLines: readonly MatchableOpenLine[];
  readonly ports: Pick<PurchasingPorts, 'packageTypes'>;
  readonly units: ReadonlyMap<string, UnitRecord>;
}): PackingListRow[] {
  const mappedByRow = new Map(args.mapped.map((row) => [row.rowNumber, row]));
  const readyBefore = args.rows.filter(readyForChecks);
  const tolerance = toleranceIssues({ rows: readyBefore, openLines: args.openLines });
  const afterPackage = args.rows.map((row) => {
    const mapped = mappedByRow.get(row.rowNumber);
    if (mapped === undefined || row.outcome === 'refused') return row;
    return withIssues(
      row,
      packageFieldIssues({ mapped, row, ports: args.ports, units: args.units }),
    );
  });
  const repeated = repeatedPackageNumberIssues(afterPackage);
  const afterNumbers = afterPackage.map((row) => {
    const issue = repeated.get(row.rowNumber);
    return issue ? withIssues(row, [issue]) : row;
  });
  return afterNumbers.map((row) => {
    const issue = tolerance.get(row.rowNumber);
    return issue ? withIssues(row, [issue]) : row;
  });
}

/** Weight-unit codes the package checks still need to look up. */
export function packageCheckUnitCodes(mapped: readonly MappedRow[]): string[] {
  const codes = new Set<string>();
  for (const row of mapped) {
    const weightUnit = row.values['weightUnit'];
    if (weightUnit) codes.add(weightUnit);
  }
  return [...codes];
}

/** Declared package for a ready mapped row; used by commit. */
export function packingListDeclaredUnit(mapped: MappedRow, orderedUnit: string) {
  const typeKey = mapped.values['packageType'] ?? '';
  const built = packageFromMapped({ mapped, typeKey, orderedUnit });
  if ('missingWeightUnit' in built) {
    throw new Error(`Ready row ${mapped.rowNumber} is missing a weight unit.`);
  }
  return { ...built, lotCode: mapped.values['lotCode'] ?? null };
}
