import {
  inventoryReadLimits,
  packingListErrors,
  packingListFields,
  packingListImportSchema,
  packingListLimits,
  packingListRequiredFields,
  packingListTemplateHeaders,
  type PackingListImport,
  type PackingListMapping,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import {
  applyMapping,
  createNameSimilaritySuggester,
  createXlsxParser,
  ImportMappingError,
  ImportParseError,
  parseCsv,
  parseDateCell,
  type Cell,
  type ImportFileSpec,
  type MappingDefinition,
  type MappedRow,
  type RawTable,
  type TargetField,
} from '@loomtiq/migration';
import { invalid, PurchasingRefusal } from './errors';
import { headingInFile, isSameHeading } from './import-headings';
import { documentDateHeader } from './packing-list-template';
import { parseQuery, type PurchasingReadCaller } from './read-support';
import { assertOwnSupplier } from './supplier-party';

const requiredColumns = packingListRequiredFields.filter((f) => f !== 'supplierDocumentNumber');
const decimalFields = new Set(['quantity', 'netWeight', 'grossWeight']);
/** Floor below the default 0.5 so short headers such as Qty still pair with Quantity (~0.22). */
const suggestionMinimumConfidence = 0.2;
const targetFields: TargetField[] = packingListFields.map((name) => ({
  name,
  type: decimalFields.has(name) ? 'decimal' : 'text',
  label: packingListTemplateHeaders[name],
  required: (requiredColumns as readonly string[]).includes(name),
}));
const suggestMapping = createNameSimilaritySuggester(suggestionMinimumConfidence);

const refuse = (
  error: (typeof packingListErrors)[keyof typeof packingListErrors],
  field: string,
): never => {
  throw new PurchasingRefusal(error, [{ field }]);
};

type PackingListMappedParse = {
  readonly status: 'mapped';
  readonly request: PackingListImport;
  readonly table: RawTable;
  readonly mapping: PackingListMapping;
  readonly mapped: MappedRow[];
  readonly branchId: string;
};

type PackingListIncompleteParse = {
  readonly status: 'mapping_incomplete';
  readonly request: PackingListImport;
  readonly table: RawTable;
  readonly mapping: PackingListMapping;
  readonly suggestedMapping: PackingListMapping;
  readonly missingField: string;
  readonly branchId: string;
};

type PackingListParseResult = PackingListMappedParse | PackingListIncompleteParse;

function isPackingListField(name: string): name is (typeof packingListFields)[number] {
  return (packingListFields as readonly string[]).includes(name);
}

async function suggestedPackingListMapping(
  headers: readonly string[],
): Promise<PackingListMapping> {
  const suggested = await suggestMapping.suggest({
    sourceHeaders: [...headers],
    sampleValues: {},
    targetFields,
  });
  const fields: PackingListMapping['fields'] = {};
  for (const column of suggested.columns) {
    if (isPackingListField(column.target)) fields[column.target] = column.source;
  }
  return { fields, attributes: {} };
}

/** The filled cell beside a label of the template's header block, or null. */
function headerBlockCell(preamble: RawTable['preamble'], label: string): Cell {
  const cell = preamble?.find((row) => isSameHeading(String(row[0] ?? ''), label))?.[1] ?? null;
  return cell === null || String(cell).trim() === '' ? null : cell;
}

export function documentFromPreamble(preamble: RawTable['preamble']): string | null {
  const cell = headerBlockCell(preamble, packingListTemplateHeaders.supplierDocumentNumber);
  return cell === null ? null : String(cell).trim();
}

/** The document's own date, or the text of a cell that holds no date. */
export type HeaderDocumentDate =
  | { readonly kind: 'none' }
  | { readonly kind: 'date'; readonly date: string }
  | { readonly kind: 'unreadable'; readonly text: string };

export function documentDateFromPreamble(
  preamble: RawTable['preamble'],
  fileSpec: ImportFileSpec,
): HeaderDocumentDate {
  const cell = headerBlockCell(preamble, documentDateHeader);
  if (cell === null) return { kind: 'none' };
  const parsed = parseDateCell(cell, fileSpec);
  return parsed.ok
    ? { kind: 'date', date: parsed.value }
    : { kind: 'unreadable', text: String(cell) };
}

/** The date the file states, or null when it states none or one that nobody can read. */
export const statedDateOf = (headerDate: HeaderDocumentDate): string | null =>
  headerDate.kind === 'date' ? headerDate.date : null;

/** Drop stale headers so a missing column becomes mapping_incomplete, never ImportMappingError. */
function effectiveMapping(
  request: PackingListMapping,
  headers: readonly string[],
): PackingListMapping {
  const fields: PackingListMapping['fields'] = {};
  for (const field of packingListFields) {
    const chosen = request.fields[field];
    const heading =
      (chosen === undefined ? undefined : headingInFile(headers, chosen)) ??
      headingInFile(headers, packingListTemplateHeaders[field]);
    if (heading !== undefined) fields[field] = heading;
  }
  return { fields, attributes: request.attributes };
}

function toMigrationMapping(mapping: PackingListMapping): MappingDefinition {
  return {
    sourceSystem: 'packing-list',
    entity: 'package-row',
    columns: Object.entries(mapping.fields)
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([target, source]) => ({ source, target })),
  };
}

/** Shared branch guard for multipart import previews. */
export function requirePreviewBranch(
  activeBranchId: string | null | undefined,
  message: string,
): asserts activeBranchId is string {
  if (!activeBranchId) {
    throw new AuthError(AuthErrorCode.outsideScope, message);
  }
}

/** Shared byte-size guard; `refuse` throws the route's file-too-large refusal. */
export function assertImportFileSize(
  byteLength: number,
  maxBytes: number,
  refuseTooLarge: () => never,
): void {
  if (byteLength > maxBytes) refuseTooLarge();
}

/** Shared row-count guard for import uploads. */
export function assertImportRowCount(rowCount: number, maxRows: number): void {
  if (rowCount > maxRows) {
    throw invalid('file', `The file has more than ${maxRows} rows.`);
  }
}

/**
 * Parse csv or xlsx; prefer `sheet` when present, otherwise the first sheet.
 * Packing lists pass `headerRow: 3` for the Packages template layout.
 */
export async function parseTable(
  bytes: Uint8Array,
  format: 'csv' | 'xlsx',
  options: {
    sheet: string;
    headerRow?: number;
    refuseUnreadable: () => never;
  },
): Promise<RawTable> {
  try {
    if (format === 'csv') return parseCsv(bytes);
    const parser = createXlsxParser();
    try {
      return await parser.parse(bytes, {
        sheet: options.sheet,
        ...(options.headerRow !== undefined ? { headerRow: options.headerRow } : {}),
      });
    } catch (error) {
      if (
        error instanceof ImportParseError &&
        error.message === `Sheet "${options.sheet}" not found.`
      ) {
        return await parser.parse(bytes);
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof ImportParseError) options.refuseUnreadable();
    throw error;
  }
}

function integerDigitCount(value: string): number {
  const [integerPart = ''] = value.replace('-', '').split('.');
  return integerPart.replace(/^0+(?=\d)/, '').length;
}

function withoutField(values: Record<string, string>, field: string): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (key !== field) next[key] = value;
  }
  return next;
}

/**
 * Refuse decimals with more digits before the point than the contracts and columns hold; leave the file text unchanged.
 * `fields` names the decimal targets; `labelOf` supplies the header word in the issue message.
 */
export function refuseOversizedDecimals(
  mapped: readonly MappedRow[],
  fields: ReadonlySet<string>,
  labelOf: (field: string) => string,
): MappedRow[] {
  const { integerDigits } = inventoryReadLimits;
  return mapped.map((row) => {
    let values = row.values;
    const issues = [...row.issues];
    for (const field of fields) {
      const value = values[field];
      if (value === undefined || integerDigitCount(value) <= integerDigits) continue;
      values = withoutField(values, field);
      issues.push({
        rowNumber: row.rowNumber,
        field,
        code: 'invalid',
        message: `Row ${row.rowNumber}: ${labelOf(field)} has more than ${integerDigits} digits before the decimal point.`,
      });
    }
    return { rowNumber: row.rowNumber, values, issues };
  });
}

async function incompleteParse(args: {
  request: PackingListImport;
  table: RawTable;
  mapping: PackingListMapping;
  missingField: string;
  branchId: string;
}): Promise<PackingListIncompleteParse> {
  return {
    status: 'mapping_incomplete',
    request: args.request,
    table: args.table,
    mapping: args.mapping,
    suggestedMapping: await suggestedPackingListMapping(args.table.headers),
    missingField: args.missingField,
    branchId: args.branchId,
  };
}

function missingRequiredColumn(
  mapping: PackingListMapping,
  headers: readonly string[],
): string | undefined {
  return requiredColumns.find((field) => {
    const header = mapping.fields[field];
    return header === undefined || !headers.includes(header);
  });
}

export async function parseAndMap(
  caller: PurchasingReadCaller,
  input: { readonly payload: unknown; readonly fileBytes: Uint8Array },
): Promise<PackingListParseResult> {
  requirePreviewBranch(caller.activeBranchId, 'Choose a branch before you preview a packing list.');
  assertImportFileSize(input.fileBytes.byteLength, packingListLimits.fileBytesMax, () =>
    refuse(packingListErrors.fileTooLarge, 'file'),
  );
  const request = parseQuery(packingListImportSchema, input.payload);
  assertOwnSupplier(caller.partyId, request.supplierId);
  const table = await parseTable(input.fileBytes, request.fileFormat, {
    sheet: 'Packages',
    headerRow: 3,
    refuseUnreadable: () => refuse(packingListErrors.fileUnreadable, 'file'),
  });
  assertImportRowCount(table.rows.length, packingListLimits.rowsMax);
  const mapping = effectiveMapping(request.mapping, table.headers);
  const branchId = caller.activeBranchId;
  const missing = missingRequiredColumn(mapping, table.headers);
  if (missing !== undefined) {
    return incompleteParse({ request, table, mapping, missingField: missing, branchId });
  }
  try {
    const mapped = applyMapping(table, toMigrationMapping(mapping), targetFields, {
      dateFormat: request.dateFormat,
      decimalSeparator: request.decimalSeparator,
    });
    return {
      status: 'mapped',
      request,
      table,
      mapping,
      mapped: refuseOversizedDecimals(
        mapped,
        decimalFields,
        (field) => packingListTemplateHeaders[field as keyof typeof packingListTemplateHeaders],
      ),
      branchId,
    };
  } catch (error) {
    if (error instanceof ImportMappingError) {
      return incompleteParse({ request, table, mapping, missingField: 'mapping', branchId });
    }
    throw error;
  }
}
