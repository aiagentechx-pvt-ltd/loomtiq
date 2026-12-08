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

async function parseXlsx(bytes: Uint8Array): Promise<RawTable> {
  const parser = createXlsxParser();
  try {
    return await parser.parse(bytes, { sheet: 'Packages', headerRow: 3 });
  } catch (error) {
    if (error instanceof ImportParseError && error.message === 'Sheet "Packages" not found.') {
      return await parser.parse(bytes);
    }
    throw error;
  }
}

async function parseTable(
  bytes: Uint8Array,
  format: PackingListImport['fileFormat'],
): Promise<RawTable> {
  try {
    if (format === 'csv') return parseCsv(bytes);
    return await parseXlsx(bytes);
  } catch (error) {
    if (error instanceof ImportParseError) refuse(packingListErrors.fileUnreadable, 'file');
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

/** Refuse decimals that would not fit NUMERIC(precision, …); leave the file text unchanged. */
function refuseOversizedDecimals(mapped: readonly MappedRow[]): MappedRow[] {
  return mapped.map((row) => {
    let values = row.values;
    const issues = [...row.issues];
    for (const field of decimalFields) {
      const value = values[field];
      if (value === undefined || digitCount(value) <= quantityPrecision) continue;
      values = withoutField(values, field);
      issues.push({
        rowNumber: row.rowNumber,
        field,
        code: 'invalid',
        message: `Row ${row.rowNumber}: ${packingListTemplateHeaders[field as keyof typeof packingListTemplateHeaders]} exceeds ${quantityPrecision} digits.`,
      });
    }
    return { rowNumber: row.rowNumber, values, issues };
  });
}

export async function parseAndMap(
  caller: PurchasingReadCaller,
  input: { readonly payload: unknown; readonly fileBytes: Uint8Array },
) {
  if (!caller.activeBranchId) {
    throw new AuthError(
      AuthErrorCode.outsideScope,
      'Choose a branch before you preview a packing list.',
    );
  }
  if (input.fileBytes.byteLength > packingListLimits.fileBytesMax)
    refuse(packingListErrors.fileTooLarge, 'file');
  const request = parseQuery(packingListImportSchema, input.payload);
  const table = await parseTable(input.fileBytes, request.fileFormat);
  if (table.rows.length > packingListLimits.rowsMax) {
    throw invalid('file', `The file has more than ${packingListLimits.rowsMax} rows.`);
  }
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
    mapped: refuseOversizedDecimals(mapped),
    branchId: caller.activeBranchId,
  };
}
