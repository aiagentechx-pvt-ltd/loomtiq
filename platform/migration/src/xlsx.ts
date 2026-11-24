import { buildTable } from './table';
import { ImportParseError, type Cell, type RawTable } from './types';

/** Port: turns an uploaded workbook into a table. The default implementation uses exceljs. */
export interface SheetParser {
  parse(bytes: Uint8Array, options?: { sheet?: string }): Promise<RawTable>;
}

function plain(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value;
  const v = value as Record<string, unknown>;
  if (Array.isArray(v['richText'])) return (v['richText'] as { text: string }[]).map((p) => p.text).join('');
  if ('result' in v) return plain(v['result']); // formula: keep the computed value
  if (typeof v['text'] === 'string') return v['text']; // hyperlink
  if (typeof v['error'] === 'string') return v['error'];
  return String(value);
}

/** Reads the first (or a named) worksheet of an .xlsx file. exceljs is loaded on first use. */
export function createXlsxParser(): SheetParser {
  return {
    async parse(bytes, options = {}) {
      const { default: ExcelJS } = await import('exceljs');
      const workbook = new ExcelJS.Workbook();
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
        for (let c = 1; c <= sheet.columnCount; c += 1) cells.push(plain(row.getCell(c).value));
        if (cells.some((c) => c !== null && c !== '')) records.push({ rowNumber, cells });
      });
      return buildTable(records);
    },
  };
}
