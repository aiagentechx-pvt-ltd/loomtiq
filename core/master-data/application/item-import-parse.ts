import {
  itemImportLimits,
  itemImportRowSchema,
  itemImportUploadSchema,
  itemMasterMessages,
  type AttributeInput,
  type ItemImportPreview,
  type ItemImportRow,
} from '@loomtiq/contracts';
import type { MappedRow } from '@loomtiq/migration';
import type { ItemAttributeDefinition, ItemDefinitionTopics } from '../domain/pack';
import { missingRequired } from '../domain/required-attributes';
import { invalid, parseQuery } from './deps';
import { assertImportHeaders } from './import-headers';
import { itemValueProblems } from './item-attributes';
import { readItemCells, readItemTable } from './item-import-cells';
import { attributeHeader, itemAttributesOf, itemImportHeaders } from './item-import-columns';
import { fileTooLarge } from './item-import-refusal';

export type ColumnRefusal = ItemImportPreview['rows'][number]['refusals'][number];

export interface ItemImportUpload {
  /** The JSON sent beside the file. */
  readonly payload: unknown;
  readonly fileBytes: Uint8Array;
}

/** One row of the file, with every fault that the file and the pack alone show. */
export interface ParsedItemRow {
  readonly rowNumber: number;
  /** The text of each filled and readable cell by its column header. */
  readonly cells: Readonly<Record<string, string>>;
  /** Null when a cell does not fit the contract. */
  readonly row: ItemImportRow | null;
  readonly refusals: readonly ColumnRefusal[];
}

const WHOLE_NUMBER = /^\d+$/;

/** The header that holds each field of the contract's import row. */
const headerOfField: Readonly<Record<Exclude<keyof ItemImportRow, 'attributes'>, string>> = {
  code: itemImportHeaders.code,
  name: itemImportHeaders.name,
  baseUnitCode: itemImportHeaders.baseUnit,
  baseDecimals: itemImportHeaders.baseDecimals,
  roundMode: itemImportHeaders.roundMode,
  itemClass: itemImportHeaders.itemClass,
};
const HEADER_BY_FIELD: ReadonlyMap<PropertyKey, string> = new Map(Object.entries(headerOfField));

/** Reads the file. Nothing here asks the database, so the same file always gives the same rows. */
export async function parseItemImport(
  definitions: ItemDefinitionTopics,
  { payload, fileBytes }: ItemImportUpload,
): Promise<ParsedItemRow[]> {
  const { fileFormat } = parseQuery(itemImportUploadSchema, payload);
  if (fileBytes.byteLength > itemImportLimits.fileBytesMax) {
    throw fileTooLarge();
  }
  const table = await readItemTable(fileBytes, fileFormat);
  assertImportHeaders(definitions, table.headers);
  if (table.rows.length > itemImportLimits.rowsMax) {
    throw invalid('file', `The file has more than ${itemImportLimits.rowsMax} rows.`);
  }
  const mapped = readItemCells(table, definitions);
  const firstRowOfCode = new Map<string, number>();
  return mapped.map((mappedRow) => {
    const parsed = parseRow(mappedRow, definitions);
    const code = parsed.cells[itemImportHeaders.code]?.toLowerCase();
    const firstRow = code === undefined ? undefined : firstRowOfCode.get(code);
    if (code !== undefined && firstRow === undefined) {
      firstRowOfCode.set(code, mappedRow.rowNumber);
    }
    return firstRow === undefined ? parsed : withRepeatedCode(parsed, firstRow);
  });
}

function parseRow(
  { rowNumber, values, issues }: MappedRow,
  definitions: ItemDefinitionTopics,
): ParsedItemRow {
  const cellRefusals = issues.map(({ field, message }) => ({ column: field, message }));
  const refusedColumns = new Set(cellRefusals.map((refusal) => refusal.column));
  // A refused cell is used no further: its text may be one that the database cannot take.
  const cells = Object.fromEntries(
    Object.entries(values).filter(([column]) => !refusedColumns.has(column)),
  );
  const parsed = itemImportRowSchema.safeParse(contractFieldsOf(cells, definitions));
  const furtherRefusals = [
    ...fieldRefusals(parsed.error?.issues ?? []),
    ...classRefusals(cells, definitions),
    ...attributeRefusals(cells, definitions),
  ];
  return {
    rowNumber,
    cells,
    row: parsed['data'] ?? null,
    refusals: [
      ...cellRefusals,
      ...furtherRefusals.filter(({ column }) => !refusedColumns.has(column)),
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
): ColumnRefusal[] {
  return issues.flatMap(({ path, message }) => {
    const column = HEADER_BY_FIELD.get(path[0] ?? '');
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
): ColumnRefusal[] {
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
): ColumnRefusal[] {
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
  if (word === 'true') {
    return true;
  }
  return word === 'false' ? false : text;
}

function withRepeatedCode(parsed: ParsedItemRow, firstRow: number): ParsedItemRow {
  const repeated = {
    column: itemImportHeaders.code,
    message: `The code is already in row ${firstRow} of this file.`,
  };
  return { ...parsed, refusals: [...parsed.refusals, repeated] };
}
