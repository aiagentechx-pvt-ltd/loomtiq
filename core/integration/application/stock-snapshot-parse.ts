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
  type Cell,
  type MappedRow,
  type RawRow,
  type RawTable,
  type TargetField,
} from '@loomtiq/migration';
import { isKnownUnit, unitDecimals } from '@loomtiq/quantity';
import { z } from 'zod';
import { stockKeyOf } from '../domain/stock-comparison';
import { invalidRequest } from './refusal';

type StockFileField = keyof typeof stockSnapshotHeaders;

const stockFileFields: readonly StockFileField[] = ['itemCode', 'locationCode', 'quantity', 'unit'];
/** Where an issue of the whole file is shown: the contract gives every issue a row. */
export const HEADER_ROW_NUMBER = 1;
/** Every XLSX file is a ZIP file, and starts with these bytes. */
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
const CONTROL_CHARACTER = /\p{Cc}/u;
/** What the workbook reader gives for a cell whose formula failed, or for a value it does not know. */
const UNREADABLE_CELL = /^(#(N\/A|REF!|NAME\?|VALUE!|DIV\/0!|NULL!|NUM!)|\[object Object\])$/;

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
    )
    .refine((code) => !UNREADABLE_CELL.test(code), 'the cell holds a formula that gives no code');

/** What the mapping does not check. The mapping has already made the quantity a plain decimal. */
const parsedStockRowSchema = z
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

type ParsedStockRow = z.output<typeof parsedStockRowSchema> & { readonly rowNumber: number };

/** `rows` leaves out each row that has an issue; `rowCount` counts it. */
export interface StockFile {
  readonly rowCount: number;
  readonly rows: readonly ParsedStockRow[];
  readonly issues: readonly StockSnapshotIssue[];
}

/** Strict, because a code in another encoding would be stored with its letters replaced. */
function utf8Text(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    const message = 'The file is not in UTF-8. Save it as "CSV UTF-8", or as XLSX.';
    throw invalidRequest([{ field: 'file', message }]);
  }
}

async function readTable(bytes: Uint8Array): Promise<RawTable> {
  const isWorkbook = ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte);
  try {
    return isWorkbook ? await createXlsxParser().parse(bytes) : parseCsv(utf8Text(bytes));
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
  const message = `${tooLarge.message} At most ${integrationOperationLimits.snapshotRowsMax}.`;
  return [
    ...missingHeadings,
    { rowNumber: HEADER_ROW_NUMBER, field: null, code: tooLarge.code, message, value },
  ];
}

/** The cells of a row by field, as the file has them. */
function cellsByField({ headers }: RawTable, { cells }: RawRow): Map<string, Cell> {
  return new Map(
    mapping.columns.map(({ source, target }) => [target, cells[headers.indexOf(source)] ?? null]),
  );
}

/** As a person finds it in the file. A date cell holds midnight UTC, whatever the server's time zone. */
function cellText(cell: Cell): string | null {
  if (cell === null) return null;
  const isDate = cell instanceof Date && !Number.isNaN(cell.getTime());
  return isDate ? cell.toISOString().replace('T00:00:00.000Z', '') : String(cell);
}

type RowProblem = Pick<StockSnapshotIssue, 'field' | 'code' | 'message'>;

function checkRow({ rowNumber, values, issues }: MappedRow): {
  row: ParsedStockRow | null;
  problems: readonly RowProblem[];
} {
  if (issues.length > 0) return { row: null, problems: issues };
  const checked = parsedStockRowSchema.safeParse(values);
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

/** A spreadsheet can turn a code such as 12-1 into a date as it is typed. The code itself is lost. */
function dateProblems(rowNumber: number, cells: ReadonlyMap<string, Cell>): RowProblem[] {
  return ['itemCode', 'locationCode']
    .filter((field) => cells.get(field) instanceof Date)
    .map((field) => ({
      field,
      code: 'invalid',
      message: `Row ${rowNumber}: the spreadsheet turned this code into a date. Format the column as text.`,
    }));
}

/** Writes the first row of each item and location into `firstRowNumbers`, and names every later one. */
function repeatedRowProblem(
  { rowNumber, values: { itemCode, locationCode } }: MappedRow,
  firstRowNumbers: Map<string, number>,
): RowProblem | null {
  if (itemCode === undefined || locationCode === undefined) return null;
  // Two formula errors have the same text and can stand for different codes.
  if (UNREADABLE_CELL.test(itemCode) || UNREADABLE_CELL.test(locationCode)) return null;
  const key = stockKeyOf({ itemCode, locationCode });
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

  const rows: ParsedStockRow[] = [];
  const issues: StockSnapshotIssue[] = [];
  const firstRowNumbers = new Map<string, number>();
  applyMapping(table, mapping, targetFields, fileSpec).forEach((mapped, index) => {
    const { rowNumber } = mapped;
    const rawRow = table.rows[index];
    if (!rawRow) throw new Error(`Mapped row ${rowNumber} is not in the stock file.`);
    const cells = cellsByField(table, rawRow);
    const dates = dateProblems(rowNumber, cells);
    // The mapping can refuse a date cell too, for its time part. The problem that says what to do stays.
    const dateFields = new Set(dates.map(({ field }) => field));
    const { row, problems } = checkRow(mapped);
    // One date can stand for different codes, so its row is not compared.
    const repeated = dates.length > 0 ? null : repeatedRowProblem(mapped, firstRowNumbers);
    const allProblems = [
      ...problems.filter(({ field }) => !dateFields.has(field)),
      ...dates,
      ...(repeated ? [repeated] : []),
    ];
    if (row && allProblems.length === 0) rows.push(row);
    for (const { field, code, message } of allProblems) {
      const value = field === null ? null : cellText(cells.get(field) ?? null);
      issues.push({ rowNumber, field, code, message, value });
    }
  });
  return { rowCount, rows, issues };
}
