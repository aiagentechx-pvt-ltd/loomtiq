import { itemImportErrors, type itemImportUploadSchema } from '@loomtiq/contracts';
import {
  applyMapping,
  createXlsxParser,
  ImportParseError,
  parseCsv,
  type Cell,
  type RawTable,
  type RowIssue,
} from '@loomtiq/migration';
import type { z } from 'zod';
import type { ItemDefinitionTopics } from '../domain/pack';
import { isSameHeader, itemImportColumns, type ItemImportColumn } from './item-import-columns';
import { ItemImportRefusal } from './item-import-refusal';

/** A spreadsheet keeps 15 digits of a number. Any digit after them may be wrong. */
const EXACT_DIGITS_MAX = 15;
/** What a spreadsheet shows for a formula that failed. */
const FORMULA_ERRORS: ReadonlySet<string> = new Set([
  '#DIV/0!',
  '#N/A',
  '#NAME?',
  '#NULL!',
  '#NUM!',
  '#REF!',
  '#VALUE!',
]);
/** NUL, which no database text can hold, and the mark that replaces bytes that are not UTF-8. */
const UNREADABLE_CHARACTERS = ['\u0000', '\uFFFD'];

/** What the upload says about the file: its format, and how it writes numbers and dates. */
type FileFormats = z.infer<typeof itemImportUploadSchema>;

export interface ItemCells {
  readonly rowNumber: number;
  /** By column header: numbers with a decimal point, dates as `YYYY-MM-DD`, any other cell as text. */
  readonly values: Readonly<Record<string, string>>;
  /** The filled cells by column header, as they are in the file. */
  readonly fileTexts: Readonly<Record<string, string>>;
  readonly issues: readonly Pick<RowIssue, 'field' | 'code' | 'message'>[];
}

export async function readItemTable(
  fileBytes: Uint8Array,
  fileFormat: FileFormats['fileFormat'],
): Promise<RawTable> {
  try {
    return fileFormat === 'csv' ? parseCsv(fileBytes) : await createXlsxParser().parse(fileBytes);
  } catch (error) {
    if (error instanceof ImportParseError) {
      throw new ItemImportRefusal(itemImportErrors.fileUnreadable, [
        { field: 'file', message: error.message },
      ]);
    }
    throw error;
  }
}

/** The cells of every row by column header. A cell whose value is lost or in doubt is an issue. */
export function readItemCells(
  table: RawTable,
  definitions: ItemDefinitionTopics,
  { dateFormat, decimalSeparator }: FileFormats,
): ItemCells[] {
  const columns = itemImportColumns(definitions);
  const columnsInFile = columns.flatMap((column) => {
    const source = table.headers.find((candidate) => isSameHeader(candidate, column.header));
    return source === undefined
      ? []
      : [{ ...column, source, position: table.headers.indexOf(source) }];
  });
  const mapped = applyMapping(
    table,
    {
      sourceSystem: 'item-import',
      entity: 'item',
      columns: columnsInFile.map(({ source, header }) => ({ source, target: header })),
    },
    columns.map(({ header, type, required }) => ({ name: header, type, required })),
    { dateFormat, decimalSeparator },
  );
  return mapped.map(({ rowNumber, values, issues }, index) => {
    const cells = columnsInFile.map(({ header, type, position }) => ({
      header,
      type,
      cell: table.rows[index]?.cells[position] ?? null,
    }));
    const damaged = cells.flatMap(({ header, type, cell }) => {
      const message = cellProblem(cell) ?? groupingProblem(cell, type, decimalSeparator);
      return message === null ? [] : [{ field: header, code: 'invalid' as const, message }];
    });
    const damagedColumns = new Set(damaged.map(({ field }) => field));
    return {
      rowNumber,
      values,
      fileTexts: Object.fromEntries(
        cells.flatMap(({ header, cell }) => (cell === null ? [] : [[header, fileText(cell)]])),
      ),
      issues: [...issues.filter(({ field }) => !damagedColumns.has(field)), ...damaged],
    };
  });
}

function fileText(cell: Exclude<Cell, null>): string {
  // An invalid date has no ISO text.
  return cell instanceof Date && !Number.isNaN(cell.getTime()) ? cell.toISOString() : String(cell);
}

/** 1,250 is 1250 to one reader and 1.25 to another, so a number has no other mark than its separator. */
function groupingProblem(
  cell: Cell,
  type: ItemImportColumn['type'],
  decimalSeparator: FileFormats['decimalSeparator'],
): string | null {
  const otherMark = decimalSeparator === '.' ? ',' : '.';
  return type === 'decimal' && typeof cell === 'string' && cell.includes(otherMark)
    ? `The number has "${otherMark}" in it, and the file writes decimals with "${decimalSeparator}".`
    : null;
}

function cellProblem(cell: Cell): string | null {
  if (typeof cell === 'number') {
    return significantDigits(cell) > EXACT_DIGITS_MAX
      ? `A number cell keeps ${EXACT_DIGITS_MAX} digits. Format the cell as text and enter the value again.`
      : null;
  }
  if (typeof cell !== 'string') {
    return null;
  }
  if (FORMULA_ERRORS.has(cell.trim())) {
    return `The formula of this cell failed (${cell.trim()}).`;
  }
  return UNREADABLE_CHARACTERS.some((character) => cell.includes(character))
    ? 'The cell has characters that cannot be read. Save a .csv file as UTF-8.'
    : null;
}

function significantDigits(cell: number): number {
  const [digits = ''] = String(Math.abs(cell)).split('e');
  return digits.replace('.', '').replace(/^0+/, '').length;
}
