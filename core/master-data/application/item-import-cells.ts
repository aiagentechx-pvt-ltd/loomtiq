import { itemImportErrors } from '@loomtiq/contracts';
import {
  applyMapping,
  createXlsxParser,
  ImportParseError,
  parseCsv,
  type Cell,
  type MappedRow,
  type RawTable,
} from '@loomtiq/migration';
import type { ItemDefinitionTopics } from '../domain/pack';
import { isSameHeader, itemImportColumns } from './item-import-columns';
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

export async function readItemTable(
  fileBytes: Uint8Array,
  fileFormat: 'csv' | 'xlsx',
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

/** Every cell as text by its column header. A cell whose value is lost or in doubt is an issue. */
export function readItemCells(table: RawTable, definitions: ItemDefinitionTopics): MappedRow[] {
  const columns = itemImportColumns(definitions);
  const columnsInFile = columns.flatMap(({ header }) => {
    const source = table.headers.find((candidate) => isSameHeader(candidate, header));
    return source === undefined ? [] : [{ source, target: header }];
  });
  const mapped = applyMapping(
    table,
    { sourceSystem: 'item-import', entity: 'item', columns: columnsInFile },
    columns.map(({ header, required }) => ({ name: header, type: 'text', required })),
    { dateFormat: 'YYYY-MM-DD', decimalSeparator: '.' },
  );
  const positions = columnsInFile.map(({ source, target }) => ({
    header: target,
    position: table.headers.indexOf(source),
  }));
  return mapped.map((row, index) => ({
    ...row,
    issues: [
      ...row.issues,
      ...positions.flatMap(({ header, position }) => {
        const problem = cellProblem(table.rows[index]?.cells[position] ?? null);
        return problem === null
          ? []
          : [
              {
                rowNumber: row.rowNumber,
                field: header,
                code: 'invalid' as const,
                message: problem,
              },
            ];
      }),
    ],
  }));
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
