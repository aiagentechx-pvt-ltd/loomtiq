import { ImportParseError, type Cell, type RawRow, type RawTable } from './types';

/**
 * For CSV and workbooks. Each row is filled up to the number of headers, so a wide header makes every row
 * wide. `workbookLimits.cells` counts the cells of the file itself, before the rows are filled.
 */
const MAX_TABLE_CELLS = 5_000_000;

/** Turn records into a table: the first record is the header. Header names are trimmed, non-empty and unique. */
export function buildTable(records: { rowNumber: number; cells: Cell[] }[]): RawTable {
  const [head, ...body] = records;
  if (!head) throw new ImportParseError('The file is empty: no header row found.');
  const headers = head.cells.map((c) => (c === null ? '' : String(c)).trim());
  const seen = new Set<string>();
  headers.forEach((h, i) => {
    if (!h) throw new ImportParseError(`Header in column ${i + 1} is blank.`);
    if (seen.has(h)) throw new ImportParseError(`Header "${h}" appears more than once.`);
    seen.add(h);
  });
  if (body.length * headers.length > MAX_TABLE_CELLS) {
    throw new ImportParseError(`${body.length} rows of ${headers.length} columns make more than ${MAX_TABLE_CELLS} cells.`);
  }
  const rows: RawRow[] = body.map((r) => {
    if (r.cells.length > headers.length && r.cells.slice(headers.length).some((c) => c !== null && c !== '')) {
      throw new ImportParseError(`Row ${r.rowNumber} has more values than the ${headers.length} headers.`);
    }
    return { rowNumber: r.rowNumber, cells: headers.map((_, i) => r.cells[i] ?? null) };
  });
  return { headers, rows };
}
