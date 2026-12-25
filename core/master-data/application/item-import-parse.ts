import {
  itemImportLimits,
  itemImportRowSchema,
  itemImportUploadSchema,
  itemMasterMessages,
  type AttributeInput,
  type ItemImportPreview,
  type ItemImportRow,
} from '@loomtiq/contracts';
import type { ItemAttributeDefinition, ItemDefinitionTopics } from '../domain/pack';
import { missingRequired } from '../domain/required-attributes';
import { invalid, parseQuery } from './deps';
import { assertImportHeaders } from './import-headers';
import { itemValueProblems } from './item-attributes';
import {
  readItemCells,
  readItemTable,
  type ColumnFault,
  type ItemCells,
} from './item-import-cells';
import { attributeHeader, itemAttributesOf, itemImportHeaders } from './item-import-columns';
import { fileTooLarge } from './item-import-refusal';

type RowRefusal = ItemImportPreview['rows'][number]['refusals'][number];
/** `field` is the header of the column at fault. An item file has no refusal of a whole row. */
export type ColumnRefusal = RowRefusal & { readonly field: string };

export interface ItemImportUpload {
  /** The JSON sent beside the file. */
  readonly payload: unknown;
  readonly fileBytes: Uint8Array;
}

/** One row of the file, with every fault that the file and the pack alone show. */
export interface ParsedItemRow {
  readonly rowNumber: number;
  /** The value of each filled and readable cell by its column header. */
  readonly cells: Readonly<Record<string, string>>;
  readonly fileTexts: ItemCells['fileTexts'];
  /** As the contract carries it, a refused cell with its own text. Null when a cell does not fit. */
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
  const description = parseQuery(itemImportUploadSchema, payload);
  if (fileBytes.byteLength > itemImportLimits.fileBytesMax) {
    throw fileTooLarge();
  }
  const table = await readItemTable(fileBytes, description.fileFormat);
  assertImportHeaders(definitions, table.headers);
  if (table.rows.length > itemImportLimits.rowsMax) {
    throw invalid('file', `The file has more than ${itemImportLimits.rowsMax} rows.`);
  }
  const mapped = readItemCells(table, definitions, description);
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
  { rowNumber, values, fileTexts, faults }: ItemCells,
  definitions: ItemDefinitionTopics,
): ParsedItemRow {
  const refusedColumns = new Set(faults.map(({ field }) => field));
  // A refused cell is used no further: its text may be one that the database cannot take.
  const cells = Object.fromEntries(
    Object.entries(values).filter(([column]) => !refusedColumns.has(column)),
  );
  // Its own text stays in the row, so that the row never looks like one with an empty cell.
  const refusedTexts = Object.fromEntries(
    Object.entries(fileTexts).filter(([column]) => refusedColumns.has(column)),
  );
  const parsed = itemImportRowSchema.safeParse(
    contractFieldsOf({ ...cells, ...refusedTexts }, definitions),
  );
  const furtherFaults = [
    ...fieldFaults(parsed.error?.issues ?? []),
    ...classFaults(cells, definitions),
    ...attributeFaults(cells, definitions),
  ];
  return {
    rowNumber,
    cells,
    fileTexts,
    row: parsed['data'] ?? null,
    refusals: refusalsOf(fileTexts, [
      ...faults,
      ...furtherFaults.filter(({ field }) => !refusedColumns.has(field)),
    ]),
  };
}

/** Each fault with what the file has in that cell. */
export function refusalsOf(
  fileTexts: ItemCells['fileTexts'],
  faults: readonly ColumnFault[],
): ColumnRefusal[] {
  return faults.map(({ code, field, message }) => ({
    code,
    field,
    message,
    value: fileTexts[field] ?? null,
  }));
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

/** The contract's refusals of the fixed columns. `attributeFaults` checks the values of attributes. */
function fieldFaults(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): ColumnFault[] {
  return issues.flatMap(({ path, message }) => {
    const column = HEADER_BY_FIELD.get(path[0] ?? '');
    if (column === undefined) {
      return [];
    }
    // The contract says "expected number" to a text such as 2.5 or two.
    const isDecimals = column === itemImportHeaders.baseDecimals;
    return [
      {
        code: 'invalid',
        field: column,
        message: isDecimals ? itemMasterMessages.baseDecimals : message,
      },
    ];
  });
}

function classFaults(
  cells: ParsedItemRow['cells'],
  definitions: ItemDefinitionTopics,
): ColumnFault[] {
  const itemClass = cells[itemImportHeaders.itemClass];
  if (itemClass === undefined) {
    return [];
  }
  if (!definitions.classes.some((candidate) => candidate.code === itemClass)) {
    return [
      {
        code: 'reference',
        field: itemImportHeaders.itemClass,
        message: `Item class "${itemClass}" is not defined.`,
      },
    ];
  }
  const attributeCodes = filledAttributes(cells, definitions).map(
    ({ definition }) => definition.code,
  );
  return missingRequired(definitions, { itemClass, attributeCodes, activeVariants: [] }).map(
    ({ attributeCode }) => ({
      code: 'required',
      field: attributeHeader(attributeCode),
      message: `Class "${itemClass}" requires attribute "${attributeCode}".`,
    }),
  );
}

function attributeFaults(
  cells: ParsedItemRow['cells'],
  definitions: ItemDefinitionTopics,
): ColumnFault[] {
  return filledAttributes(cells, definitions).flatMap(({ definition, text }) =>
    itemValueProblems(definition, attributeInputOf(definition, text)).map((message) => ({
      code: 'invalid',
      field: attributeHeader(definition.code),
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
  const repeated: ColumnFault = {
    code: 'duplicate',
    field: itemImportHeaders.code,
    message: `The code is already in row ${firstRow} of this file.`,
  };
  return {
    ...parsed,
    refusals: [...parsed.refusals, ...refusalsOf(parsed.fileTexts, [repeated])],
  };
}
