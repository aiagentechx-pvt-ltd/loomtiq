import {
  integrationOperationErrors,
  integrationOperationLimits,
  inventoryCommandLimits,
  inventoryReadLimits,
  itemMasterLimits,
  stockSnapshotHeaders,
  type StockSnapshotIssue,
} from '@loomtiq/contracts';
import { compareDecimal, parseDecimal } from '@loomtiq/decimal';
import {
  applyMapping,
  createXlsxParser,
  ImportParseError,
  parseCsv,
  type MappedRow,
  type RawTable,
  type TargetField,
} from '@loomtiq/migration';
import { isKnownUnit, unitDecimals } from '@loomtiq/quantity';
import { z } from 'zod';
import { invalidRequest } from './refusal';

type StockFileField = keyof typeof stockSnapshotHeaders;

const stockFileFields: readonly StockFileField[] = ['itemCode', 'locationCode', 'quantity', 'unit'];
const HEADER_ROW_NUMBER = 1;
/** Every XLSX file is a ZIP file, and starts with these bytes. */
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
const CONTROL_CHARACTER = /\p{Cc}/u;

const targetFields: TargetField[] = stockFileFields.map((field) => ({
  name: field,
  label: stockSnapshotHeaders[field],
  type: field === 'quantity' ? 'decimal' : 'text',
  required: true,
}));
const mapping = {
  sourceSystem: 'external system',
  entity: 'stock file',
  columns: stockFileFields.map((field) => ({ source: stockSnapshotHeaders[field], target: field })),
};
/** The contract has no field for how a file writes its numbers, so it is fixed. A stock file has no dates. */
const fileSpec = { decimalSeparator: '.', dateFormat: 'YYYY-MM-DD' } as const;

const codeSchema = (lengthMax: number) =>
  z
    .string()
    .max(lengthMax, `a code has at most ${lengthMax} characters`)
    .refine(
      (code) => !CONTROL_CHARACTER.test(code),
      'the code has a character that cannot be shown',
    );

/** What the mapping does not check. The mapping has already made the quantity a plain decimal. */
const stockFileRowSchema = z
  .object({
    itemCode: codeSchema(itemMasterLimits.codeLength),
    locationCode: codeSchema(inventoryCommandLimits.codeLength),
    quantity: z
      .string()
      .refine((value) => compareDecimal(value, '0') >= 0, 'the quantity is below zero')
      .refine(
        (value) => value.replace(/\..*/, '').length <= inventoryReadLimits.integerDigits,
        `the quantity has more than ${inventoryReadLimits.integerDigits} digits before the decimal point`,
      ),
    // Stops here, because the check below cannot look up the decimals of an unknown unit.
    unit: z
      .string()
      .toUpperCase()
      .refine(isKnownUnit, { abort: true, error: 'the unit is not known' }),
  })
  .refine(({ quantity, unit }) => parseDecimal(quantity).decimalPlaces() <= unitDecimals(unit), {
    path: ['quantity'],
    error: 'the quantity has more decimals than its unit allows',
  });

type StockFileRow = z.output<typeof stockFileRowSchema> & { readonly rowNumber: number };

/** `rows` leaves out each row that has an issue; `rowCount` counts it. */
export interface StockFile {
  readonly rowCount: number;
  readonly rows: readonly StockFileRow[];
  readonly issues: readonly StockSnapshotIssue[];
}

async function readTable(bytes: Uint8Array): Promise<RawTable> {
  const isWorkbook = ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte);
  try {
    return isWorkbook ? await createXlsxParser().parse(bytes) : parseCsv(bytes);
  } catch (error) {
    if (!(error instanceof ImportParseError)) throw error;
    throw invalidRequest([{ field: 'file', message: error.message }]);
  }
}

/** Issues that make it pointless to read the rows. */
function tableIssues({ headers, rows }: RawTable): StockSnapshotIssue[] {
  const missingHeadings = stockFileFields
    .filter((field) => !headers.includes(stockSnapshotHeaders[field]))
    .map((field) => ({
      rowNumber: HEADER_ROW_NUMBER,
      field,
      code: integrationOperationErrors.snapshotHeadersWrong.code,
      message: `The column heading "${stockSnapshotHeaders[field]}" is missing.`,
      value: null,
    }));
  if (rows.length <= integrationOperationLimits.snapshotRowsMax) return missingHeadings;
  const tooLarge = integrationOperationErrors.snapshotTooLarge;
  const value = String(rows.length);
  return [...missingHeadings, { rowNumber: HEADER_ROW_NUMBER, field: null, ...tooLarge, value }];
}

/** The cell as the file has it, for a person to find it by. */
function cellText({ headers, rows }: RawTable, rowIndex: number, field: string): string | null {
  const column = mapping.columns.find(({ target }) => target === field);
  const cell = column && rows[rowIndex]?.cells[headers.indexOf(column.source)];
  return cell === undefined || cell === null ? null : String(cell);
}

type RowProblem = Pick<StockSnapshotIssue, 'field' | 'code' | 'message'>;

function checkRow({ rowNumber, values, issues }: MappedRow): {
  row: StockFileRow | null;
  problems: readonly RowProblem[];
} {
  if (issues.length > 0) return { row: null, problems: issues };
  const checked = stockFileRowSchema.safeParse(values);
  if (checked.success) return { row: { rowNumber, ...checked.data }, problems: [] };
  return {
    row: null,
    problems: checked.error.issues.map(({ path, message }) => ({
      field: String(path[0]),
      code: 'invalid',
      message: `Row ${rowNumber}: ${message}.`,
    })),
  };
}

/** An item and location is one, whatever the case of its codes, as in master data. */
function repeatedRowProblem(
  { rowNumber, values: { itemCode, locationCode } }: MappedRow,
  firstRowNumbers: Map<string, number>,
): RowProblem | null {
  if (itemCode === undefined || locationCode === undefined) return null;
  const key = JSON.stringify([itemCode.toLowerCase(), locationCode.toLowerCase()]);
  const firstRowNumber = firstRowNumbers.get(key);
  if (firstRowNumber === undefined) {
    firstRowNumbers.set(key, rowNumber);
    return null;
  }
  const { code, message } = integrationOperationErrors.snapshotRowRepeated;
  return { field: 'itemCode', code, message: `${message} First on row ${firstRowNumber}.` };
}

/** Reads an uploaded stock file, CSV or XLSX. Refuses a file that is neither. */
export async function parseStockFile(bytes: Uint8Array): Promise<StockFile> {
  const table = await readTable(bytes);
  const rowCount = table.rows.length;
  const wholeFileIssues = tableIssues(table);
  if (wholeFileIssues.length > 0) return { rowCount, rows: [], issues: wholeFileIssues };

  const rows: StockFileRow[] = [];
  const issues: StockSnapshotIssue[] = [];
  const firstRowNumbers = new Map<string, number>();
  applyMapping(table, mapping, targetFields, fileSpec).forEach((mapped, index) => {
    const { row, problems } = checkRow(mapped);
    const repeated = repeatedRowProblem(mapped, firstRowNumbers);
    const allProblems = repeated ? [...problems, repeated] : problems;
    if (row && !repeated) rows.push(row);
    for (const { field, code, message } of allProblems) {
      const value = field === null ? null : cellText(table, index, field);
      issues.push({ rowNumber: mapped.rowNumber, field, code, message, value });
    }
  });
  return { rowCount, rows, issues };
}
