import { Readable } from 'node:stream';
import type { Cell as SheetCell, Workbook, Worksheet } from 'exceljs';
import { buildTable } from './table';
import { ImportParseError, type Cell, type RawTable } from './types';
import { assertSheetsSize, readRange, type SheetContent } from './sheet-size';
import { notReadable, tooLarge, workbookLimits } from './workbook-limits';
import { keepNeededParts } from './workbook-parts';

/** Port: turns an uploaded workbook into a table. The default implementation uses exceljs. */
export interface SheetParser {
  parse(bytes: Uint8Array, options?: { sheet?: string; headerRow?: number }): Promise<RawTable>;
}

function plain(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value;
  const v = value as Record<string, unknown>;
  if (Array.isArray(v['richText'])) return (v['richText'] as { text: string }[]).map((p) => p.text).join('');
  if (typeof v['error'] === 'string') return v['error'];
  return String(value);
}

/**
 * The value a cell shows. The caller passes `ValueType.Formula`, because exceljs is loaded only on
 * first use.
 */
function readCell({ type, result, value }: SheetCell, formulaValueType: SheetCell['type']): Cell {
  // exceljs leaves a result of 0 or false out of a formula's `value`, but keeps it in `result`.
  return plain(type === formulaValueType ? result : value);
}

/** What exceljs makes of a 0 in a cell with a date format, in the 1900 and in the 1904 date system. */
const ZERO_IN_1900_SYSTEM = Date.UTC(1899, 11, 30);
const ZERO_IN_1904_SYSTEM = Date.UTC(1904, 0, 1);

/**
 * Gives a 0 of the 1904 system, or less, as the 1900 system gives a 0, so that every field refuses it.
 * A formula on an empty cell gives 0. A real 1 Jan 1904 is stored as the same 0, so it is refused too.
 */
function withZeroAsIn1900System(cell: Cell): Cell {
  return cell instanceof Date && cell.getTime() <= ZERO_IN_1904_SYSTEM ? new Date(ZERO_IN_1900_SYSTEM) : cell;
}

/** The step of exceljs that reads `xl/workbook.xml`, before it reads any date. Its types leave it out. */
interface WorkbookPartReader {
  parseWorkbook(part: Readable): Promise<{ properties: { date1904?: boolean } }>;
}

const SAYS_1904_WITH_TRUE = /<workbookPr\b[^<>]*\sdate1904\s*=\s*["']true["']/;

/**
 * Replaces the step of exceljs that reads the date system, for this workbook only. exceljs knows only
 * `date1904="1"`. LibreOffice writes "true", and without this every date is read four years early.
 */
function recognizeDateSystem(workbook: Workbook): void {
  const reader = workbook.xlsx as unknown as WorkbookPartReader;
  const parseWorkbook = reader.parseWorkbook.bind(reader);
  reader.parseWorkbook = async (part) => {
    const chunks: string[] = [];
    for await (const chunk of part) chunks.push(String(chunk));
    // Pass the chunks on, not the joined text: exceljs holds all parsed tags of one chunk in memory at once.
    const parsed = await parseWorkbook(Readable.from(chunks));
    const date1904 = parsed.properties.date1904 || SAYS_1904_WITH_TRUE.test(chunks.join(''));
    return { ...parsed, properties: { ...parsed.properties, date1904 } };
  };
}

/** Settings of a sheet that an import never uses. */
const UNUSED_SHEET_SETTINGS = ['cols', 'dataValidations', 'drawing', 'hyperlinks', 'picture', 'tableParts'];

/** The workbook as exceljs has parsed it, before it makes any cell. Its types leave this step out. */
interface ParsedWorkbook {
  /** The list of sheets, in the order of the tabs. */
  sheets?: { id: number }[];
  worksheets: SheetContent[];
  definedNames: unknown[];
  sharedStrings?: { model: { values: unknown[] } };
  styles?: { index: { numFmt: Record<string, string> } };
}

/** The step of exceljs that connects the parsed parts of a workbook. Its types leave it out. */
interface WorkbookAssembler {
  reconcile(parsed: ParsedWorkbook, options: unknown): void;
}

/**
 * Refuses a number format longer than Excel accepts, and drops each `[` that is never closed. exceljs
 * looks in the format for the letters of a date, once for every cell. A `[` without an end does not change
 * what it finds, but costs it a search through the rest of the format.
 */
function withoutOpenBrackets(format: string): string {
  if (format.length > workbookLimits.numberFormatLength) {
    throw new ImportParseError(`A number format has more than ${workbookLimits.numberFormatLength} characters.`);
  }
  const closedUpTo = format.lastIndexOf(']') + 1;
  return format.slice(0, closedUpTo) + format.slice(closedUpTo).replaceAll('[', '');
}

/**
 * Leaves out what the import does not need, so that exceljs does no work for it. Refuses a number format
 * that is too long.
 */
function keepOnlyValues(parsed: ParsedWorkbook): void {
  parsed.definedNames = [];
  // exceljs uses the id as the place in a list, so a high id would make a long list.
  parsed.sheets?.forEach((sheet, index) => (sheet.id = index + 1));
  for (const { rows } of parsed.worksheets) rows?.forEach((row) => delete row.styleId);
  if (parsed.sharedStrings) {
    const { model } = parsed.sharedStrings;
    model.values = model.values.map(plain); // joins a formatted text once, not for each cell that shows it
  }
  if (parsed.styles) {
    const { numFmt } = parsed.styles.index;
    for (const [id, format] of Object.entries(numFmt)) numFmt[id] = withoutOpenBrackets(format);
  }
}

/** Moves the merged ranges out of the sheets, because this reader fills them itself. */
function takeMergedRanges(sheets: SheetContent[], mergedRanges: Map<number, string[]>): void {
  for (const sheet of sheets) {
    mergedRanges.set(sheet.id, sheet.mergeCells ?? []);
    sheet.mergeCells = [];
  }
}

/**
 * Adds a step to exceljs, for this workbook only, after it has parsed the sheets and before it makes their
 * cells. The step refuses sheets that are too large and leaves out what is not needed. Returns the merged
 * ranges by sheet id, which are there once the workbook is loaded.
 */
function addStepBeforeCells(workbook: Workbook): Map<number, string[]> {
  const mergedRanges = new Map<number, string[]>();
  const assembler = workbook.xlsx as unknown as WorkbookAssembler;
  const reconcile = assembler.reconcile.bind(assembler);
  assembler.reconcile = (parsed, options) => {
    if ((parsed.sheets?.length ?? 0) > workbookLimits.parts) throw tooLarge(`${workbookLimits.parts} sheets`);
    assertSheetsSize(parsed.worksheets);
    keepOnlyValues(parsed);
    reconcile(parsed, options); // also gives each sheet its id
    takeMergedRanges(parsed.worksheets, mergedRanges);
  };
  return mergedRanges;
}

/** Gives every cell of a merged range the value of its first cell, which is what the sheet shows. */
function fillMergedCells(sheet: Worksheet, ranges: string[], formulaValueType: SheetCell['type']): void {
  for (const { top, left, bottom, right } of ranges.map(readRange)) {
    const shown = readCell(sheet.getCell(top, left), formulaValueType);
    for (let row = top; row <= bottom; row += 1) {
      for (let column = left; column <= right; column += 1) sheet.getCell(row, column).value = shown;
    }
  }
}

interface SheetRecord {
  readonly rowNumber: number;
  readonly cells: Cell[];
}

/** Reads the rows that hold a value. A row ends at its last cell, so the rows can differ in length. */
function readRecords(sheet: Worksheet, formulaValueType: SheetCell['type']): SheetRecord[] {
  const { date1904 } = sheet.workbook.properties;
  const records: SheetRecord[] = [];
  let characters = 0;
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const cells = new Array<Cell>(row.cellCount).fill(null);
    row.eachCell((sheetCell, column) => {
      const cell = readCell(sheetCell, formulaValueType);
      cells[column - 1] = date1904 ? withZeroAsIn1900System(cell) : cell;
      if (typeof cell === 'string') characters += cell.length;
    });
    if (characters > workbookLimits.characters) throw tooLarge(`${workbookLimits.characters} characters`);
    if (cells.some((c) => c !== null && c !== '')) records.push({ rowNumber, cells });
  });
  return records;
}

function withoutTrailingBlanks(cells: Cell[]): Cell[] {
  let end = cells.length;
  while (end > 0 && (cells[end - 1] === null || cells[end - 1] === '')) end -= 1;
  return cells.slice(0, end);
}

/** Loads the file into the workbook, and returns the merged ranges by sheet id. */
async function load(workbook: Workbook, bytes: Uint8Array): Promise<Map<number, string[]>> {
  const file = await keepNeededParts(Buffer.from(bytes));
  recognizeDateSystem(workbook);
  const mergedRanges = addStepBeforeCells(workbook);
  try {
    // exceljs types ask for ArrayBuffer but accept any byte buffer at runtime.
    await workbook.xlsx.load(file as unknown as ArrayBuffer, { ignoreNodes: UNUSED_SHEET_SETTINGS });
  } catch (error) {
    if (error instanceof ImportParseError) throw error;
    throw notReadable((error as Error).message);
  }
  return mergedRanges;
}

/**
 * Reads the first (or a named) worksheet of an .xlsx file. exceljs is loaded on first use.
 * `headerRow` is the 1-based sheet row of the column headers (default 1); the rows above it
 * come back as `preamble`.
 */
export function createXlsxParser(): SheetParser {
  return {
    async parse(bytes, options = {}) {
      const headerRow = options.headerRow ?? 1;
      if (!Number.isInteger(headerRow) || headerRow < 1) {
        throw new ImportParseError(`The header row must be a whole number from 1, not ${headerRow}.`);
      }
      const { default: ExcelJS } = await import('exceljs');
      const workbook = new ExcelJS.Workbook();
      const mergedRanges = await load(workbook, bytes);
      const sheet = options.sheet ? workbook.getWorksheet(options.sheet) : workbook.worksheets[0];
      if (!sheet) {
        throw new ImportParseError(options.sheet ? `Sheet "${options.sheet}" not found.` : 'The workbook has no sheets.');
      }
      fillMergedCells(sheet, mergedRanges.get(sheet.id) ?? [], ExcelJS.ValueType.Formula);
      const records = readRecords(sheet, ExcelJS.ValueType.Formula);
      // A header row the caller names must exist and hold the headers. Without one, the first
      // non-empty row is the header, as before, and an empty sheet keeps buildTable's message.
      if (options.headerRow !== undefined) {
        if (headerRow > sheet.rowCount) {
          throw new ImportParseError(`Header row ${headerRow} is past the last row (${sheet.rowCount}).`);
        }
        if (!records.some((r) => r.rowNumber === headerRow)) {
          throw new ImportParseError(`Header row ${headerRow} is empty.`);
        }
      }
      const preamble = records.filter((r) => r.rowNumber < headerRow).map((r) => withoutTrailingBlanks(r.cells));
      const tableRecords = records.filter((r) => r.rowNumber >= headerRow);
      // The sheet's column count includes the preamble, which may be wider than the table.
      // Not Math.max(...): a sheet can have more rows than a call can take arguments.
      const width = tableRecords.reduce((widest, r) => Math.max(widest, withoutTrailingBlanks(r.cells).length), 0);
      const [headerRecord] = tableRecords;
      // A value in a column without a heading is reported as a blank heading.
      while (headerRecord && headerRecord.cells.length < width) headerRecord.cells.push(null);
      const table = buildTable(tableRecords.map((r) => ({ rowNumber: r.rowNumber, cells: r.cells.slice(0, width) })));
      return headerRow === 1 ? table : { ...table, preamble };
    },
  };
}
