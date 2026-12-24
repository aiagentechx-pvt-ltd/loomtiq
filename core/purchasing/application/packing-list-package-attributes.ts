import {
  purchasingCommandErrors,
  type PackingListMapping,
  type PackingListRow,
  type StockAttribute,
} from '@loomtiq/contracts';
import {
  parseDateCell,
  parseDecimalCell,
  type Cell,
  type ImportFileSpec,
  type MappedRow,
  type RawTable,
} from '@loomtiq/migration';
import { PurchasingRefusal } from './errors';
import { headingInFile } from './import-headings';
import { assertPackageAttributes } from './package-attribute-check';
import { issueOf } from './packing-list-matching';
import { packingListAttributeHeader } from './packing-list-template';
import type { PackageType, PurchasingPorts, UnitRecord } from './ports';

type PackingListIssue = PackingListRow['issues'][number];
type AttributeDefinition = PackageType['attributes'][number];

export type AttributeColumn = {
  code: string;
  header: string;
  definition: AttributeDefinition;
};

/** Edition yes/no words → stock boolean strings (import toolkit translation shape). */
export function packingListYesNoTranslations(words: {
  readonly yes: string;
  readonly no: string;
}): Readonly<Record<string, string>> {
  return { [words.yes]: 'true', [words.no]: 'false' };
}

function attributeDefinitions(types: readonly PackageType[]): Map<string, AttributeDefinition> {
  const byCode = new Map<string, AttributeDefinition>();
  for (const type of types) {
    for (const attribute of type.attributes) {
      if (!byCode.has(attribute.code)) byCode.set(attribute.code, attribute);
    }
  }
  return byCode;
}

/** Header for each pack attribute code: request mapping, else #58's template header when present. */
export function attributeHeadersOf(
  types: readonly PackageType[],
  mapping: PackingListMapping,
  headers: readonly string[],
): AttributeColumn[] {
  const columns: AttributeColumn[] = [];
  for (const [code, definition] of attributeDefinitions(types)) {
    const chosen = mapping.attributes[code];
    const header =
      (chosen === undefined ? undefined : headingInFile(headers, chosen)) ??
      headingInFile(headers, packingListAttributeHeader(definition));
    if (header !== undefined) columns.push({ code, header, definition });
  }
  return columns;
}

/** The headings that fill no field and no attribute, so a misspelt one is seen before the import. */
export function unusedPackingListHeadings(
  types: readonly PackageType[],
  mapping: PackingListMapping,
  headers: readonly string[],
): string[] {
  const used = new Set([
    ...Object.values(mapping.fields),
    ...attributeHeadersOf(types, mapping, headers).map(({ header }) => header),
  ]);
  return headers.filter((header) => !used.has(header));
}

function cellAt(table: RawTable, rowNumber: number, header: string): Cell {
  const column = table.headers.indexOf(header);
  if (column < 0) return null;
  const row = table.rows.find((candidate) => candidate.rowNumber === rowNumber);
  return row?.cells[column] ?? null;
}

function isBlankCell(cell: Cell): boolean {
  return cell === null || (typeof cell === 'string' && cell.trim() === '');
}

function parseBooleanCell(
  cell: Cell,
  raw: string,
  booleanTranslations: Readonly<Record<string, string>>,
): { ok: true; value: string } | { ok: false; raw: string } {
  if (typeof cell === 'boolean') return { ok: true, value: cell ? 'true' : 'false' };
  if (Object.hasOwn(booleanTranslations, raw)) {
    return { ok: true, value: booleanTranslations[raw] as string };
  }
  if (raw === 'true' || raw === 'false') return { ok: true, value: raw };
  return { ok: false, raw };
}

function parseAttributeValue(args: {
  definition: AttributeDefinition;
  cell: Cell;
  fileSpec: ImportFileSpec;
  booleanTranslations: Readonly<Record<string, string>>;
}): { ok: true; value: string } | { ok: false; raw: string } {
  const { definition, cell, fileSpec, booleanTranslations } = args;
  const raw = cell === null || cell === undefined ? '' : String(cell).trim();
  if (definition.valueType === 'date') {
    const parsed = parseDateCell(cell, fileSpec);
    return parsed.ok ? { ok: true, value: parsed.value } : { ok: false, raw };
  }
  if (definition.valueType === 'decimal') {
    const parsed = parseDecimalCell(cell, fileSpec, { name: definition.code, type: 'decimal' });
    return parsed.ok ? { ok: true, value: parsed.value } : { ok: false, raw };
  }
  if (definition.valueType === 'boolean') {
    return parseBooleanCell(cell, raw, booleanTranslations);
  }
  return raw === '' ? { ok: false, raw } : { ok: true, value: raw };
}

/** Reads attribute cells for one package row; parse failures become row issues. */
export function attributesFromRow(args: {
  mapped: MappedRow;
  table: RawTable;
  columns: readonly AttributeColumn[];
  fileSpec: ImportFileSpec;
  booleanTranslations: Readonly<Record<string, string>>;
}): { attributes: StockAttribute[]; issues: PackingListIssue[] } {
  const attributes: StockAttribute[] = [];
  const issues: PackingListIssue[] = [];
  for (const column of args.columns) {
    const cell = cellAt(args.table, args.mapped.rowNumber, column.header);
    if (isBlankCell(cell)) continue;
    const parsed = parseAttributeValue({
      definition: column.definition,
      cell,
      fileSpec: args.fileSpec,
      booleanTranslations: args.booleanTranslations,
    });
    if (!parsed.ok) {
      issues.push(
        issueOf({
          error: purchasingCommandErrors.packageAttributeInvalid,
          field: column.code,
          value: parsed.raw,
          detail: `${purchasingCommandErrors.packageAttributeInvalid.message} (${parsed.raw})`,
        }),
      );
      continue;
    }
    attributes.push({
      code: column.code,
      value: parsed.value,
      source: 'supplier',
      ...(column.definition.unit !== null ? { unit: column.definition.unit } : {}),
    });
  }
  return { attributes, issues };
}

function attributeCodeFromRefusal(
  error: PurchasingRefusal,
  pkg: { attributes: readonly StockAttribute[] },
): string {
  const message = error.fields?.[0]?.message ?? '';
  const open = message.lastIndexOf('(');
  const close = message.lastIndexOf(')');
  if (open < 0 || close <= open) return 'attributes';
  const detail = message.slice(open + 1, close);
  const separator = detail.indexOf(', ');
  const named = separator < 0 ? detail : detail.slice(separator + 2);
  if (pkg.attributes.some((attribute) => attribute.code === named)) return named;
  const byValue = pkg.attributes.find((attribute) => attribute.value === named);
  if (byValue !== undefined) return byValue.code;
  return named === '' ? 'attributes' : named;
}

/** Runs save attribute rules and turns a whole-save refusal into one row issue. */
export function packageAttributeIssues(args: {
  ports: Pick<PurchasingPorts, 'packageTypes' | 'checkPackageAttributes'>;
  units: ReadonlyMap<string, UnitRecord>;
  pkg: { label: string; typeKey: string; attributes: readonly StockAttribute[] };
}): PackingListIssue[] {
  try {
    assertPackageAttributes({
      ports: args.ports,
      units: args.units,
      field: 'attributes',
      pkg: args.pkg,
    });
    return [];
  } catch (error) {
    if (!(error instanceof PurchasingRefusal)) throw error;
    const field = attributeCodeFromRefusal(error, args.pkg);
    const attribute = args.pkg.attributes.find((entry) => entry.code === field);
    const [first] = error.fields ?? [];
    return [
      {
        code: error.refusalCode,
        field,
        message: first?.message ?? error.contractMessage,
        value: attribute?.value ?? field,
      },
    ];
  }
}
