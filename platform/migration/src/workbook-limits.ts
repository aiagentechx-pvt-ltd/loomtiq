import { ImportParseError } from './types';

/**
 * What the reader accepts. The size of the file says little about it, because a workbook is compressed.
 * The largest import takes 20,000 rows. With 30 filled columns such a file is still within the limits.
 */
export const workbookLimits = {
  /** The files packed inside the workbook, such as its sheets and its pictures. */
  parts: 2_000,
  unpackedBytes: 32 * 1024 * 1024,
  /** The list of sheets, and the list that links it to their parts. Neither holds a cell. */
  sheetListBytes: 2 * 1024 * 1024,
  /** Opening tags: one for each cell, and one more for its value. exceljs keeps an object for each. */
  elements: 1_500_000,
  /**
   * An opening tag with the text after it, which exceljs reads as a whole. A cell holds at most 32,767
   * characters, of up to six bytes.
   */
  elementBytes: 256 * 1024,
  /** Tabs, line feeds and carriage returns. The XML parser handles each on its own, so they cost more. */
  lineBreaks: 8_000_000,
  /** Cells from column A to the last filled or merged one, added up over the rows of all sheets. */
  cells: 1_000_000,
  /** The last row and column of the .xlsx format. */
  rowNumber: 1_048_576,
  columnNumber: 16_384,
  /** The characters of all cells that are read. A text counts once for each cell that shows it. */
  characters: 32 * 1024 * 1024,
  /** The longest number format that Excel accepts. */
  numberFormatLength: 255,
} as const;

export function notReadable(reason: string): ImportParseError {
  return new ImportParseError(`The file is not a readable .xlsx workbook: ${reason}`);
}

/** `limit` names what the workbook has too much of, such as "2000 parts". */
export function tooLarge(limit: string): ImportParseError {
  return new ImportParseError(
    `The workbook has more than ${limit}. Copy only the rows to import into a new workbook.`,
  );
}
