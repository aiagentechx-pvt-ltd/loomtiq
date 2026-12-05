import { neutralizeFormula } from './csv-export';

/** Excel's number format code for text: a cell with it keeps what is typed as a string. */
const TEXT_NUMBER_FORMAT = '@';

/** One worksheet to write. Every cell is text, so values stay exact (no numbers are written). */
export interface XlsxSheet {
  name: string;
  /** Rows above the column headers, such as a document number and date. Each row is a list of cells. */
  headerBlock?: readonly (readonly (string | null)[])[];
  headers: readonly string[];
  rows: readonly (readonly (string | null)[])[];
  /** Zero-based indexes of columns formatted as text, so a value typed into them later stays a string. */
  textColumns?: readonly number[];
}

function checkTextColumns(sheet: XlsxSheet): void {
  for (const index of sheet.textColumns ?? []) {
    if (!Number.isInteger(index) || index < 0 || index >= sheet.headers.length) {
      throw new Error(`Sheet "${sheet.name}": text column ${index} is not one of its ${sheet.headers.length} columns.`);
    }
  }
}

const neutralizedCell = (cell: string | null): string | null => (cell === null ? null : neutralizeFormula(cell));

/**
 * The bytes of an .xlsx workbook with one worksheet per sheet: the header block, the column
 * headers, then the rows. Text and headers are neutralized like a CSV export (technical plan D40).
 * exceljs is loaded on first use, as the reader does.
 */
export async function writeXlsx(sheets: readonly XlsxSheet[]): Promise<Uint8Array> {
  sheets.forEach(checkTextColumns);
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sheet.name);
    for (const row of [...(sheet.headerBlock ?? []), sheet.headers, ...sheet.rows]) {
      worksheet.addRow(row.map(neutralizedCell));
    }
    for (const index of sheet.textColumns ?? []) {
      worksheet.getColumn(index + 1).numFmt = TEXT_NUMBER_FORMAT;
    }
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
