import { ImportParseError } from './types';
import { tooLarge, workbookLimits } from './workbook-limits';

/** A sheet as exceljs has parsed it, before it makes any cell. */
export interface SheetContent {
  id: number;
  rows?: { number: number; styleId?: number; cells: { address?: string }[] }[] | null;
  mergeCells?: string[] | null;
}

interface CellRange {
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
}

const SHOWN_ADDRESS_LENGTH = 20;
const LETTERS_IN_ALPHABET = 26;
const CODE_BEFORE_A = 64;

function readAddress(address: string): { row: number; column: number } {
  const [, letters, digits] = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(address) ?? [];
  if (!letters || !digits) {
    const shown = address.slice(0, SHOWN_ADDRESS_LENGTH);
    throw new ImportParseError(
      `The workbook has a cell with the address "${shown}", which is not valid.`,
    );
  }
  let column = 0;
  for (const letter of letters) {
    column = column * LETTERS_IN_ALPHABET + letter.charCodeAt(0) - CODE_BEFORE_A;
  }
  const row = Number(digits);
  if (row > workbookLimits.rowNumber || column > workbookLimits.columnNumber) {
    throw new ImportParseError(`The address "${address}" lies outside a sheet.`);
  }
  return { row, column };
}

/** Reads a merged range, such as `A2:C5`. Its corners can be any two that lie opposite each other. */
export function readRange(range: string): CellRange {
  const [first = '', second = first] = range.split(':', 2);
  const from = readAddress(first);
  const to = readAddress(second);
  return {
    top: Math.min(from.row, to.row),
    left: Math.min(from.column, to.column),
    bottom: Math.max(from.row, to.row),
    right: Math.max(from.column, to.column),
  };
}

function lastColumn(cells: { address?: string }[]): number {
  let widest = 0;
  let column = 0;
  for (const { address } of cells) {
    column = address ? readAddress(address).column : column + 1; // without an address, it is the next cell
    widest = Math.max(widest, column);
  }
  return widest;
}

/** Refuses sheets that span more cells than the limit, before exceljs makes their cells. */
export function assertSheetsSize(sheets: SheetContent[]): void {
  let cells = 0;
  const addCells = (count: number) => {
    cells += count;
    if (cells > workbookLimits.cells) throw tooLarge(`${workbookLimits.cells} cells`);
  };
  for (const { rows, mergeCells } of sheets) {
    for (const row of rows ?? []) {
      if (row.number > workbookLimits.rowNumber) throw tooLarge(`${workbookLimits.rowNumber} rows`);
      // First the cells in the file, because exceljs can list one row of a damaged file several times.
      addCells(row.cells.length);
      addCells(Math.max(lastColumn(row.cells) - row.cells.length, 0)); // the empty cells between them
    }
    for (const range of mergeCells ?? []) {
      const { top, bottom, right } = readRange(range);
      addCells((bottom - top + 1) * right); // from column A, as for a row
    }
  }
}
