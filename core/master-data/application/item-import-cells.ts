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

/** The upload's own words about its file: the format, and how it writes numbers and dates. */
type ItemFileDescription = z.infer<typeof itemImportUploadSchema>;

/** Why a cell is refused. `field` is the header of its column. */
export type ColumnFault = Pick<RowIssue, 'field' | 'code' | 'message'>;

export interface ItemCells {
  readonly rowNumber: number;
  /** By column header: numbers with a decimal point, dates as `YYYY-MM-DD`, any other cell as text. */
  readonly values: Readonly<Record<string, string>>;
  /** Every filled cell by column header: text as written, a workbook's number or date as plain or ISO text. */
  readonly fileTexts: Readonly<Record<string, string>>;
  readonly faults: readonly ColumnFault[];
}

export async function readItemTable(
  fileBytes: Uint8Array,
  fileFormat: ItemFileDescription['fileFormat'],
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

/** The cells of every row by column header. A cell whose value is lost or in doubt is a fault. */
export function readItemCells(
  table: RawTable,
  definitions: ItemDefinitionTopics,
  { dateFormat, decimalSeparator }: ItemFileDescription,
): ItemCells[] {
  const columns = itemImportColumns(definitions);
  const columnsInFile = findColumns(table, columns);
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
    return {
      rowNumber,
      values,
      fileTexts: Object.fromEntries(
        cells.flatMap(({ header, cell }) =>
          cell === null || cell === '' ? [] : [[header, fileText(cell)]],
        ),
      ),
      faults: oneFaultPerCell(
        cells.flatMap((fileCell) => cellFaults(fileCell, decimalSeparator)),
        issues.map(mappingFault),
      ),
    };
  });
}

interface FileColumn extends ItemImportColumn {
  /** The header as the file writes it. */
  readonly source: string;
  readonly position: number;
}

function findColumns({ headers }: RawTable, columns: readonly ItemImportColumn[]): FileColumn[] {
  return columns.flatMap((column) => {
    const position = headers.findIndex((candidate) => isSameHeader(candidate, column.header));
    const source = headers[position];
    return source === undefined ? [] : [{ ...column, source, position }];
  });
}

/** What the cell itself shows says more than the mapping's fault, which only follows from it. */
function oneFaultPerCell(
  ofCells: readonly ColumnFault[],
  ofMapping: readonly ColumnFault[],
): ColumnFault[] {
  const fieldsAtFault = new Set(ofCells.map(({ field }) => field));
  return [...ofMapping.filter(({ field }) => !fieldsAtFault.has(field)), ...ofCells];
}

/** The mapping starts its message with the row and the column, which a refusal already names. */
function mappingFault({ rowNumber, column, field, code, message }: RowIssue): ColumnFault {
  const place = `Row ${rowNumber}${column === undefined ? '' : `, column "${column}"`}: `;
  return {
    field,
    code,
    message: message.startsWith(place) ? message.slice(place.length) : message,
  };
}

function fileText(cell: Exclude<Cell, null>): string {
  // An invalid date has no ISO text.
  return cell instanceof Date && !Number.isNaN(cell.getTime()) ? cell.toISOString() : String(cell);
}

function cellFaults(
  { header, type, cell }: Pick<ItemImportColumn, 'header' | 'type'> & { cell: Cell },
  decimalSeparator: ItemFileDescription['decimalSeparator'],
): ColumnFault[] {
  const message =
    cellProblem(cell) ?? (type === 'decimal' ? groupingProblem(cell, decimalSeparator) : null);
  return message === null ? [] : [{ field: header, code: 'invalid', message }];
}

/**
 * `applyMapping` takes the other mark as digit grouping: with a point as separator it reads 1,250 as
 * 1250. The writer may have meant 1.25, so an item file takes no grouping.
 */
function groupingProblem(
  cell: Cell,
  decimalSeparator: ItemFileDescription['decimalSeparator'],
): string | null {
  const otherMark = decimalSeparator === '.' ? ',' : '.';
  return typeof cell === 'string' && cell.includes(otherMark)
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
