import { Readable } from 'node:stream';
import type { Cell as SheetCell, Workbook } from 'exceljs';
import { buildTable } from './table';
import { ImportParseError, type Cell, type RawTable } from './types';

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
  if ('hyperlink' in v) return plain(v['text']); // a rich text, or the result of a linked formula
  if (typeof v['error'] === 'string') return v['error'];
  return String(value);
}

/**
 * The value a cell shows. A merged cell shows its master's. The caller passes `ValueType.Formula`,
 * because exceljs is loaded only on first use.
 */
function readCell({ master }: SheetCell, formulaValueType: SheetCell['type']): Cell {
  // exceljs leaves a result of 0 or false out of a formula's `value`, but keeps it in `result`.
  return plain(master.type === formulaValueType ? master.result : master.value);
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

function withoutTrailingBlanks(cells: Cell[]): Cell[] {
  let end = cells.length;
  while (end > 0 && (cells[end - 1] === null || cells[end - 1] === '')) end -= 1;
  return cells.slice(0, end);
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
      recognizeDateSystem(workbook);
      try {
        // exceljs types ask for ArrayBuffer but accept any byte buffer at runtime.
        await workbook.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
      } catch (error) {
        throw new ImportParseError(`The file is not a readable .xlsx workbook: ${(error as Error).message}`);
      }
      const sheet = options.sheet ? workbook.getWorksheet(options.sheet) : workbook.worksheets[0];
      if (!sheet) {
        throw new ImportParseError(options.sheet ? `Sheet "${options.sheet}" not found.` : 'The workbook has no sheets.');
      }
      const records: { rowNumber: number; cells: Cell[] }[] = [];
      sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
        const cells: Cell[] = [];
        for (let c = 1; c <= sheet.columnCount; c += 1) {
          const cell = readCell(row.getCell(c), ExcelJS.ValueType.Formula);
          cells.push(workbook.properties.date1904 ? withZeroAsIn1900System(cell) : cell);
        }
        if (cells.some((c) => c !== null && c !== '')) records.push({ rowNumber, cells });
      });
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
      const width = Math.max(...tableRecords.map((r) => withoutTrailingBlanks(r.cells).length), 0);
      const table = buildTable(tableRecords.map((r) => ({ rowNumber: r.rowNumber, cells: r.cells.slice(0, width) })));
      return headerRow === 1 ? table : { ...table, preamble };
    },
  };
}
