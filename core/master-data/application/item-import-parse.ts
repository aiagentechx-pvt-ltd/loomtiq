import {
  itemImportErrors,
  itemImportLimits,
  itemImportRowSchema,
  itemImportUploadSchema,
  itemMasterMessages,
  type AttributeInput,
  type ItemImportPreview,
  type ItemImportRow,
} from '@loomtiq/contracts';
import {
  applyMapping,
  createXlsxParser,
  ImportParseError,
  parseCsv,
  type MappedRow,
  type RawTable,
} from '@loomtiq/migration';
import type { ItemAttributeDefinition, ItemDefinitionTopics } from '../domain/pack';
import { missingRequired } from '../domain/required-attributes';
import { invalid, parseQuery } from './deps';
import { assertImportHeaders } from './import-headers';
import { itemValueProblems } from './item-attributes';
import {
  attributeHeader,
  isSameHeader,
  itemAttributesOf,
  itemImportColumns,
  itemImportHeaders,
} from './item-import-columns';
import { fileTooLarge, ItemImportRefusal } from './item-import-refusal';

export type ImportRefusal = ItemImportPreview['rows'][number]['refusals'][number];

export interface ItemImportUpload {
  /** The JSON sent beside the file. */
  readonly payload: unknown;
  readonly fileBytes: Uint8Array;
}

/** One row of the file, with every fault that the file and the pack alone show. */
export interface ParsedItemRow {
  readonly rowNumber: number;
  /** The text of each filled cell by its column header. */
  readonly cells: Readonly<Record<string, string>>;
  /** Null when a cell does not fit the contract. */
  readonly row: ItemImportRow | null;
  readonly refusals: readonly ImportRefusal[];
}

const WHOLE_NUMBER = /^\d+$/;

/** The header that holds each field of the contract's import row. */
const HEADER_OF_FIELD: Readonly<Record<string, string>> = {
  code: itemImportHeaders.code,
  name: itemImportHeaders.name,
  baseUnitCode: itemImportHeaders.baseUnit,
  baseDecimals: itemImportHeaders.baseDecimals,
  roundMode: itemImportHeaders.roundMode,
  itemClass: itemImportHeaders.itemClass,
};

/** Reads the file. Nothing here asks the database, so the same file always gives the same rows. */
export async function parseItemImport(
  definitions: ItemDefinitionTopics,
  { payload, fileBytes }: ItemImportUpload,
): Promise<ParsedItemRow[]> {
  const { fileFormat } = parseQuery(itemImportUploadSchema, payload);
  if (fileBytes.byteLength > itemImportLimits.fileBytesMax) {
    throw fileTooLarge();
  }
  const table = await readTable(fileBytes, fileFormat);
  assertImportHeaders(definitions, table.headers);
  if (table.rows.length > itemImportLimits.rowsMax) {
    throw invalid('file', `The file has more than ${itemImportLimits.rowsMax} rows.`);
  }
  const mapped = readCells(table, definitions);
  const firstRowOfCode = new Map<string, number>();
  return mapped.map((mappedRow) => {
    const parsed = parseRow(mappedRow, definitions);
    const code = mappedRow.values[itemImportHeaders.code]?.toLowerCase();
    const firstRow = code === undefined ? undefined : firstRowOfCode.get(code);
    if (code !== undefined && firstRow === undefined) {
      firstRowOfCode.set(code, mappedRow.rowNumber);
    }
    return firstRow === undefined ? parsed : withRepeatedCode(parsed, firstRow);
  });
}

async function readTable(fileBytes: Uint8Array, fileFormat: 'csv' | 'xlsx'): Promise<RawTable> {
  try {
    return fileFormat === 'csv' ? parseCsv(fileBytes) : await createXlsxParser().parse(fileBytes);
  } catch (error) {
    if (error instanceof ImportParseError) {
      throw new ItemImportRefusal(itemImportErrors.fileUnreadable);
    }
    throw error;
  }
}

/** Every cell stays text, so a decimal is never rounded and never guessed. */
function readCells(table: RawTable, definitions: ItemDefinitionTopics): MappedRow[] {
  const columns = itemImportColumns(definitions);
  return applyMapping(
    table,
    {
      sourceSystem: 'item-import',
      entity: 'item',
      columns: columns.flatMap(({ header }) => {
        const source = table.headers.find((candidate) => isSameHeader(candidate, header));
        return source === undefined ? [] : [{ source, target: header }];
      }),
    },
    columns.map(({ header, required }) => ({ name: header, type: 'text', required })),
    { dateFormat: 'YYYY-MM-DD', decimalSeparator: '.' },
  );
}

function parseRow(
  { rowNumber, values: cells, issues }: MappedRow,
  definitions: ItemDefinitionTopics,
): ParsedItemRow {
  const refusals = issues.map(({ field, message }) => ({ column: field, message }));
  const refusedColumns = new Set(refusals.map((refusal) => refusal.column));
  const parsed = itemImportRowSchema.safeParse(contractFieldsOf(cells, definitions));
  const shapeRefusals = fieldRefusals(parsed.error?.issues ?? []).filter(
    ({ column }) => !refusedColumns.has(column),
  );
  return {
    rowNumber,
    cells,
    row: parsed['data'] ?? null,
    refusals: [
      ...refusals,
      ...shapeRefusals,
      ...classRefusals(cells, definitions),
      ...attributeRefusals(cells, definitions),
    ],
  };
}

function contractFieldsOf(cells: ParsedItemRow['cells'], definitions: ItemDefinitionTopics) {
  const decimals = cells[itemImportHeaders.baseDecimals];
  return {
    code: cells[itemImportHeaders.code],
    name: cells[itemImportHeaders.name],
    baseUnitCode: cells[itemImportHeaders.baseUnit],
    baseDecimals: WHOLE_NUMBER.test(decimals ?? '') ? Number(decimals) : decimals,
    roundMode: cells[itemImportHeaders.roundMode],
    itemClass: cells[itemImportHeaders.itemClass],
    attributes: Object.fromEntries(
      filledAttributes(cells, definitions).map(({ definition, text }) => [definition.code, text]),
    ),
  };
}

/** The contract's refusals of the fixed columns. `attributeRefusals` checks the values of attributes. */
function fieldRefusals(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): ImportRefusal[] {
  return issues.flatMap(({ path, message }) => {
    const column = HEADER_OF_FIELD[String(path[0])];
    if (column === undefined) {
      return [];
    }
    // The contract says "expected number" to a text such as 2.5 or two.
    const isDecimals = column === itemImportHeaders.baseDecimals;
    return [{ column, message: isDecimals ? itemMasterMessages.baseDecimals : message }];
  });
}

function classRefusals(
  cells: ParsedItemRow['cells'],
  definitions: ItemDefinitionTopics,
): ImportRefusal[] {
  const itemClass = cells[itemImportHeaders.itemClass];
  if (itemClass === undefined) {
    return [];
  }
  if (!definitions.classes.some((candidate) => candidate.code === itemClass)) {
    return [
      { column: itemImportHeaders.itemClass, message: `Item class "${itemClass}" is not defined.` },
    ];
  }
  const attributeCodes = filledAttributes(cells, definitions).map(
    ({ definition }) => definition.code,
  );
  return missingRequired(definitions, { itemClass, attributeCodes, activeVariants: [] }).map(
    ({ attributeCode }) => ({
      column: attributeHeader(attributeCode),
      message: `Class "${itemClass}" requires attribute "${attributeCode}".`,
    }),
  );
}

function attributeRefusals(
  cells: ParsedItemRow['cells'],
  definitions: ItemDefinitionTopics,
): ImportRefusal[] {
  return filledAttributes(cells, definitions).flatMap(({ definition, text }) =>
    itemValueProblems(definition, attributeInputOf(definition, text)).map((message) => ({
      column: attributeHeader(definition.code),
      message,
    })),
  );
}

function filledAttributes(cells: ParsedItemRow['cells'], definitions: ItemDefinitionTopics) {
  return itemAttributesOf(definitions).flatMap((definition) => {
    const text = cells[attributeHeader(definition.code)];
    return text === undefined ? [] : [{ definition, text }];
  });
}

/** The values a save of this row sends. */
export function rowAttributes(
  cells: ParsedItemRow['cells'],
  definitions: ItemDefinitionTopics,
): AttributeInput[] {
  return filledAttributes(cells, definitions).map(({ definition, text }) =>
    attributeInputOf(definition, text),
  );
}

/** What a save sends for the text of a cell. The file names no unit: a decimal is in the pack's. */
function attributeInputOf(definition: ItemAttributeDefinition, text: string): AttributeInput {
  return {
    code: definition.code,
    value: definition.valueType === 'boolean' ? booleanOrText(text) : text,
    unit: definition.unitCode ?? null,
  };
}

/** Spreadsheets write TRUE, true or True. Any other word stays text and is refused as one. */
function booleanOrText(text: string): boolean | string {
  const word = text.toLowerCase();
  return word === 'true' || word === 'false' ? word === 'true' : text;
}

function withRepeatedCode(parsed: ParsedItemRow, firstRow: number): ParsedItemRow {
  const repeated = {
    column: itemImportHeaders.code,
    message: `The code is already in row ${firstRow} of this file.`,
  };
  return { ...parsed, refusals: [...parsed.refusals, repeated] };
}
