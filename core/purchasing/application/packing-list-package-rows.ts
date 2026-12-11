import {
  inventoryCommandMessages,
  packingListErrors,
  purchasingCommandErrors,
  purchasingMessages,
  type PackingListMapping,
  type PackingListPreview,
  type PackingListRow,
  type StockAttribute,
} from '@loomtiq/contracts';
import { addDecimal, compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import type { ImportFileSpec, MappedRow, RawTable } from '@loomtiq/migration';
import { assertPackageWeights, type DeclaredPackageInput } from './declared-package-check';
import { beyondToleranceDetail } from './declared-quantity-check';
import { PurchasingRefusal } from './errors';
import {
  attributeHeadersOf,
  attributesFromRow,
  packageAttributeIssues,
  type AttributeColumn,
  packingListYesNoTranslations,
} from './packing-list-package-attributes';
import { issueOf, type MatchableOpenLine } from './packing-list-matching';
import type { PackageType, PurchasingPorts, UnitRecord } from './ports';
import { quantityUnitPrecisionIssue } from './quantity-decimals';

export { packingListYesNoTranslations };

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
  attributes: readonly StockAttribute[];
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
    attributes: [...args.attributes],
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

function unknownTypeIssue(mapped: MappedRow, typeKey: string): PackingListIssue {
  return issueOf({
    error: purchasingCommandErrors.packageTypeUnknown,
    field: 'packageType',
    value: typeKey,
    detail: `${purchasingCommandErrors.packageTypeUnknown.message} (${mapped.values['packageNumber'] ?? ''}, ${typeKey})`,
  });
}

function weightAndAttributeIssues(args: {
  mapped: MappedRow;
  built: DeclaredPackageInput;
  ports: Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes'>;
  units: ReadonlyMap<string, UnitRecord>;
}): PackingListIssue[] {
  const valueIssues = weightValueIssues(args.built, args.units);
  if (valueIssues.length > 0) return valueIssues;
  try {
    assertPackageWeights(args.units, 'package', args.built);
  } catch (error) {
    if (!(error instanceof PurchasingRefusal)) throw error;
    return [weightMassIssue(error, args.mapped, args.built)];
  }
  return packageAttributeIssues({
    ports: args.ports,
    units: args.units,
    pkg: args.built,
  });
}

/** Declared package preview built for a ready row; commit saves these as-is. */
export type PackingListDeclaredPackage = DeclaredPackageInput & {
  readonly lotCode: string | null;
};

function packageFieldResult(args: {
  mapped: MappedRow;
  row: PackingListRow;
  table: RawTable;
  attributeColumns: readonly AttributeColumn[];
  fileSpec: ImportFileSpec;
  booleanTranslations: Readonly<Record<string, string>>;
  ports: Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes'>;
  units: ReadonlyMap<string, UnitRecord>;
}): { issues: PackingListIssue[]; declared: PackingListDeclaredPackage | null } {
  const typeKey = args.mapped.values['packageType'];
  if (typeKey === undefined) return { issues: [], declared: null };
  const knownTypes = new Set(args.ports.packageTypes().map((type) => type.typeKey));
  if (!knownTypes.has(typeKey)) {
    return { issues: [unknownTypeIssue(args.mapped, typeKey)], declared: null };
  }
  const orderedUnit = args.row.quantity?.unit ?? args.mapped.values['unit'];
  if (orderedUnit === undefined) return { issues: [], declared: null };
  const parsedAttributes = attributesFromRow({
    mapped: args.mapped,
    table: args.table,
    columns: args.attributeColumns,
    fileSpec: args.fileSpec,
    booleanTranslations: args.booleanTranslations,
  });
  if (parsedAttributes.issues.length > 0) {
    return { issues: parsedAttributes.issues, declared: null };
  }
  const built = packageFromMapped({
    mapped: args.mapped,
    typeKey,
    orderedUnit,
    attributes: parsedAttributes.attributes,
  });
  if ('missingWeightUnit' in built) {
    return {
      issues: [
        issueOf({
          error: packingListErrors.weightUnitMissing,
          field: built.missingWeightUnit,
          value: args.mapped.values[built.missingWeightUnit] ?? null,
        }),
      ],
      declared: null,
    };
  }
  const issues = weightAndAttributeIssues({
    mapped: args.mapped,
    built,
    ports: args.ports,
    units: args.units,
  });
  if (issues.length > 0) return { issues, declared: null };
  return {
    issues: [],
    declared: { ...built, lotCode: args.mapped.values['lotCode'] ?? null },
  };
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
 * Package type, weights, attributes, unique package numbers and line tolerance on matched preview
 * rows. Reuses the save weight, attribute and tolerance checks. Ready packages are the ones commit
 * saves, so attributes are parsed once.
 */
export function checkPackingListPackageRows(args: {
  readonly rows: readonly PackingListRow[];
  readonly mapped: readonly MappedRow[];
  readonly table: RawTable;
  readonly mapping: PackingListMapping;
  readonly fileSpec: ImportFileSpec;
  readonly booleanTranslations: Readonly<Record<string, string>>;
  readonly openLines: readonly MatchableOpenLine[];
  readonly ports: Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes'>;
  readonly units: ReadonlyMap<string, UnitRecord>;
}): {
  rows: PackingListRow[];
  readyPackages: ReadonlyMap<number, PackingListDeclaredPackage>;
} {
  const mappedByRow = new Map(args.mapped.map((row) => [row.rowNumber, row]));
  const attributeColumns = attributeHeadersOf(
    args.ports.packageTypes(),
    args.mapping,
    args.table.headers,
  );
  const readyBefore = args.rows.filter(readyForChecks);
  const tolerance = toleranceIssues({ rows: readyBefore, openLines: args.openLines });
  const builtByRow = new Map<number, PackingListDeclaredPackage>();
  const afterPackage = args.rows.map((row) => {
    const mapped = mappedByRow.get(row.rowNumber);
    if (mapped === undefined || row.outcome === 'refused') return row;
    const result = packageFieldResult({
      mapped,
      row,
      table: args.table,
      attributeColumns,
      fileSpec: args.fileSpec,
      booleanTranslations: args.booleanTranslations,
      ports: args.ports,
      units: args.units,
    });
    if (result.declared !== null) builtByRow.set(row.rowNumber, result.declared);
    return withIssues(row, result.issues);
  });
  const repeated = repeatedPackageNumberIssues(afterPackage);
  const afterNumbers = afterPackage.map((row) => {
    const issue = repeated.get(row.rowNumber);
    return issue ? withIssues(row, [issue]) : row;
  });
  const rows = afterNumbers.map((row) => {
    const issue = tolerance.get(row.rowNumber);
    return issue ? withIssues(row, [issue]) : row;
  });
  const readyPackages = new Map<number, PackingListDeclaredPackage>();
  for (const row of rows) {
    if (row.outcome !== 'ready') continue;
    const declared = builtByRow.get(row.rowNumber);
    if (declared !== undefined) readyPackages.set(row.rowNumber, declared);
  }
  return { rows, readyPackages };
}

/** Weight and attribute unit codes the package checks still need to look up. */
export function packageCheckUnitCodes(
  mapped: readonly MappedRow[],
  packageTypes: readonly PackageType[] = [],
): string[] {
  const codes = new Set<string>();
  for (const row of mapped) {
    const weightUnit = row.values['weightUnit'];
    if (weightUnit) codes.add(weightUnit);
  }
  for (const type of packageTypes) {
    for (const attribute of type.attributes) {
      if (attribute.unit !== null) codes.add(attribute.unit);
    }
  }
  return [...codes];
}
