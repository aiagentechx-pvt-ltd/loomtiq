import { buildTable } from './table';
import { ImportParseError, type RawTable } from './types';

export interface CsvOptions {
  /** Single character declared by the file's owner. Defaults to a comma. */
  delimiter?: string;
}

/**
 * Parse CSV text or bytes. Handles quoted fields, doubled quotes, embedded line breaks
 * (LF, CRLF or CR), a byte-order mark and blank lines. Row numbers count records, so a
 * quoted field that spans lines is one row.
 */
export function parseCsv(input: string | Uint8Array, options: CsvOptions = {}): RawTable {
  const delimiter = options.delimiter ?? ',';
  if (delimiter.length !== 1 || delimiter === '"' || delimiter === '\n' || delimiter === '\r') {
    throw new ImportParseError('The CSV delimiter must be one character that is not a quote or a line break.');
  }
  let text = typeof input === 'string' ? input : new TextDecoder('utf-8', { ignoreBOM: true }).decode(input);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const records: { rowNumber: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let field = '';
  let quoted = false; // the current field started with a quote
  let inQuotes = false;
  let recordNo = 0;

  const endField = (): void => {
    cells.push(field);
    field = '';
    quoted = false;
  };
  const endRecord = (): void => {
    recordNo += 1;
    if (!(cells.length === 0 && field === '' && !quoted)) {
      endField();
      records.push({ rowNumber: recordNo, cells });
    }
    cells = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        inQuotes = false;
        const next = text[i + 1];
        if (next !== undefined && next !== delimiter && next !== '\n' && next !== '\r') {
          throw new ImportParseError(`Row ${recordNo + 1}: unexpected text after a closing quote.`);
        }
      }
    } else if (ch === '"' && field === '' && !quoted) {
      inQuotes = true;
      quoted = true;
    } else if (ch === delimiter) {
      endField();
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      endRecord();
    } else field += ch;
  }
  if (inQuotes) throw new ImportParseError(`Row ${recordNo + 1}: a quoted value is never closed.`);
  if (field !== '' || quoted || cells.length > 0) endRecord();

  return buildTable(records);
}
