import {
  inventoryReadLimits,
  packingListErrors,
  packingListFields,
  packingListImportSchema,
  packingListLimits,
  packingListRequiredFields,
  packingListTemplateHeaders,
  type PackingListMapping,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import {
  applyMapping,
  createXlsxParser,
  ImportMappingError,
  ImportParseError,
  parseCsv,
  type MappingDefinition,
  type MappedRow,
  type RawTable,
  type TargetField,
} from '@loomtiq/migration';
import { invalid, PurchasingRefusal } from './errors';
import { parseQuery, type PurchasingReadCaller } from './read-support';

/** Total digits a quantity/weight may carry (NUMERIC precision); decimals stay as in the file. */
const quantityPrecision = inventoryReadLimits.integerDigits;
const requiredColumns = packingListRequiredFields.filter((f) => f !== 'supplierDocumentNumber');
const decimalFields = new Set(['quantity', 'netWeight', 'grossWeight']);
const targetFields: TargetField[] = packingListFields.map((name) => ({
  name,
  type: decimalFields.has(name) ? 'decimal' : 'text',
  label: packingListTemplateHeaders[name],
  required: (requiredColumns as readonly string[]).includes(name),
  ...(decimalFields.has(name) ? { precision: quantityPrecision } : {}),
}));

const refuse = (
  error: (typeof packingListErrors)[keyof typeof packingListErrors],
  field: string,
): never => {
  throw new PurchasingRefusal(error, [{ field }]);
};

export function documentFromPreamble(preamble: RawTable['preamble']): string | null {
  for (const row of preamble ?? []) {
    if (row[0] !== packingListTemplateHeaders.supplierDocumentNumber) continue;
    const text = row[1] === null || row[1] === undefined ? '' : String(row[1]).trim();
    return text === '' ? null : text;
  }
  return null;
}

/** Drop stale headers so a missing column becomes mapping_incomplete, never ImportMappingError. */
function effectiveMapping(
  request: PackingListMapping,
  headers: readonly string[],
): PackingListMapping {
  const fields: PackingListMapping['fields'] = {};
  for (const field of packingListFields) {
    const chosen = request.fields[field];
    if (chosen !== undefined && headers.includes(chosen)) {
      fields[field] = chosen;
      continue;
    }
    if (headers.includes(packingListTemplateHeaders[field])) {
      fields[field] = packingListTemplateHeaders[field];
    }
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

function digitCount(value: string): number {
  return value
    .replace('-', '')
    .replace('.', '')
    .replace(/^0+(?=\d)/, '').length;
}

function withoutField(values: Record<string, string>, field: string): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (key !== field) next[key] = value;
  }
  return next;
}

/**
 * Refuse decimals that would not fit NUMERIC(precision, …); leave the file text unchanged.
 * `fields` names the decimal targets; `labelOf` supplies the header word in the issue message.
 */
export function refuseOversizedDecimals(
  mapped: readonly MappedRow[],
  fields: ReadonlySet<string>,
  labelOf: (field: string) => string,
): MappedRow[] {
  return mapped.map((row) => {
    let values = row.values;
    const issues = [...row.issues];
    for (const field of fields) {
      const value = values[field];
      if (value === undefined || digitCount(value) <= quantityPrecision) continue;
      values = withoutField(values, field);
      issues.push({
        rowNumber: row.rowNumber,
        field,
        code: 'invalid',
        message: `Row ${row.rowNumber}: ${labelOf(field)} exceeds ${quantityPrecision} digits.`,
      });
    }
    return { rowNumber: row.rowNumber, values, issues };
  });
}

export async function parseAndMap(
  caller: PurchasingReadCaller,
  input: { readonly payload: unknown; readonly fileBytes: Uint8Array },
) {
  requirePreviewBranch(caller.activeBranchId, 'Choose a branch before you preview a packing list.');
  assertImportFileSize(input.fileBytes.byteLength, packingListLimits.fileBytesMax, () =>
    refuse(packingListErrors.fileTooLarge, 'file'),
  );
  const request = parseQuery(packingListImportSchema, input.payload);
  const table = await parseTable(input.fileBytes, request.fileFormat, {
    sheet: 'Packages',
    headerRow: 3,
    refuseUnreadable: () => refuse(packingListErrors.fileUnreadable, 'file'),
  });
  assertImportRowCount(table.rows.length, packingListLimits.rowsMax);
  const mapping = effectiveMapping(request.mapping, table.headers);
  const missing = requiredColumns.find((field) => {
    const header = mapping.fields[field];
    return header === undefined || !table.headers.includes(header);
  });
  // Suggested mapping (PUR-T10b2) left out under the stop rule.
  if (missing !== undefined) refuse(packingListErrors.mappingIncomplete, missing);
  let mapped: MappedRow[];
  try {
    mapped = applyMapping(table, toMigrationMapping(mapping), targetFields, {
      dateFormat: request.dateFormat,
      decimalSeparator: request.decimalSeparator,
    });
  } catch (error) {
    if (error instanceof ImportMappingError) refuse(packingListErrors.mappingIncomplete, 'mapping');
    throw error;
  }
  return {
    request,
    table,
    mapping,
    mapped: refuseOversizedDecimals(
      mapped,
      decimalFields,
      (field) => packingListTemplateHeaders[field as keyof typeof packingListTemplateHeaders],
    ),
    branchId: caller.activeBranchId,
  };
}
