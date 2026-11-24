import { ImportParseError, type Cell, type RawRow, type RawTable } from './types';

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
  const rows: RawRow[] = body.map((r) => {
    if (r.cells.length > headers.length && r.cells.slice(headers.length).some((c) => c !== null && c !== '')) {
      throw new ImportParseError(`Row ${r.rowNumber} has more values than the ${headers.length} headers.`);
    }
    return { rowNumber: r.rowNumber, cells: headers.map((_, i) => r.cells[i] ?? null) };
  });
  return { headers, rows };
}
