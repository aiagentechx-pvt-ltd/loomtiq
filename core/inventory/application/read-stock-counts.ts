import {
  stockCountListQuerySchema,
  stockCountPageSchema,
  stockCountReviewSchema,
  stockCountSheetSchema,
  stockCountStates,
  stockStatuses,
  type StockCountPage,
  type StockCountReview,
  type StockCountSheet,
} from '@loomtiq/contracts';
import { compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { countVariance } from '../domain/stock-count';
import { decodeIdCursor, encodeIdCursor } from '../domain/page-cursor';
import {
  findStockCountHeader,
  itemCountByCount,
  lineTotalsByCount,
  loadStockCountLines,
  namedPlacesByCount,
  pageStockCounts,
  type StockCountDetailLineRow,
  type StockCountHeaderRow,
  type StockCountNamedPlaceRow,
} from '../infra/stock-count-queries';
import { quantityIn, unitCodesOf } from './read-quantities';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

const stockCountStateSchema = z.enum(stockCountStates);
const statusSchema = z.enum(stockStatuses);

function placesOf(rows: readonly StockCountNamedPlaceRow[], stockCountId: string) {
  return rows
    .filter((row) => row.stockCountId === stockCountId)
    .map((row) => ({ id: row.locationId, code: row.locationCode }));
}

function headerFields(row: StockCountHeaderRow) {
  return {
    stockCountId: row.id,
    number: row.number,
    state: stockCountStateSchema.parse(row.state),
    blind: row.blind,
    openedOn: row.openedOn,
    frozenAt: row.frozenAt.toISOString(),
    openedBy: { id: row.openedById, name: row.openedByName },
    version: row.version,
    note: row.note,
    cancelReasonCode: row.cancelReasonCode,
    postedOn: row.postedOn,
    postedMovementIds: [...row.postedMovementIds],
  };
}

function lineVariant(row: StockCountDetailLineRow) {
  if (row.variantId === null || row.variantCode === null || row.variantLabel === null) {
    return null;
  }
  return { id: row.variantId, code: row.variantCode, label: row.variantLabel };
}

function countedPerson(row: StockCountDetailLineRow) {
  if (row.countedById === null || row.countedByName === null) {
    return null;
  }
  return { id: row.countedById, name: row.countedByName };
}

function countedAtOf(row: StockCountDetailLineRow) {
  return row.countedAt === null ? null : row.countedAt.toISOString();
}

function baseFields(row: StockCountDetailLineRow, codes: ReadonlyMap<string, string>) {
  return {
    countLineId: row.countLineId,
    lineNo: row.lineNo,
    place: { id: row.placeId, code: row.placeCode },
    item: { id: row.itemId, code: row.itemCode, name: row.itemName },
    variant: lineVariant(row),
    status: statusSchema.parse(row.status),
    statusReason: row.statusReason,
    baseUnit: codes.get(row.baseUnitId) ?? '',
    countedBy: countedPerson(row),
    countedAt: countedAtOf(row),
  };
}

function varianceOf(input: {
  expectedBase: string;
  countedBase: string;
  codes: ReadonlyMap<string, string>;
  baseUnitId: string;
}) {
  return quantityIn(
    input.codes,
    input.baseUnitId,
    countVariance(input.expectedBase, input.countedBase),
  );
}

function lineHasVariance(expectedBase: string, countedBase: string): boolean {
  return compareDecimal(countVariance(expectedBase, countedBase), '0') !== 0;
}

/**
 * When counting finished and how many lines differ, for a finished count only: while a blind count
 * is open, its counters must not learn that a line differs.
 */
function finishedFields(row: StockCountHeaderRow, varianceLineCount: number) {
  const isFinished = row.state === 'review' || row.state === 'posted';
  return isFinished
    ? { finishedAt: row.finishedAt?.toISOString() ?? null, varianceLineCount }
    : { finishedAt: null, varianceLineCount: null };
}

/** Stock counts of the caller's scope, newest first, optionally of one state. */
export async function readStockCounts(
  reader: InventoryReader,
  query: unknown,
): Promise<StockCountPage> {
  const parsed = parseQuery(stockCountListQuerySchema, query);
  const afterId = decodeIdCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const found = await pageStockCounts(tx, {
      state: parsed.state,
      afterId,
      limit: parsed.pageSize + 1,
    });
    const page = found.slice(0, parsed.pageSize);
    const stockCountIds = page.map((row) => row.id);
    const totals = await lineTotalsByCount(tx, stockCountIds);
    const itemCounts = await itemCountByCount(tx, stockCountIds);
    const placeRows = await namedPlacesByCount(tx, stockCountIds);
    const last = page[page.length - 1];
    return stockCountPageSchema.parse({
      rows: page.map((row) => {
        const counts = totals.get(row.id);
        return {
          ...headerFields(row),
          places: placesOf(placeRows, row.id),
          itemCount: itemCounts.get(row.id) ?? 0,
          lineCount: counts?.lineCount ?? 0,
          countedLineCount: counts?.countedLineCount ?? 0,
          ...finishedFields(row, counts?.varianceLineCount ?? 0),
        };
      }),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined ? encodeIdCursor(last.id) : null,
    });
  });
}

async function readCountDetail(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  stockCountId: string,
): Promise<{
  header: StockCountHeaderRow;
  lines: StockCountDetailLineRow[];
  places: { id: string; code: string }[];
  itemCount: number;
  lineCount: number;
  countedLineCount: number;
  codes: ReadonlyMap<string, string>;
} | null> {
  return readInScope(reader, async (tx) => {
    const header = await findStockCountHeader(tx, stockCountId);
    if (header === null) {
      return null;
    }
    const lines = await loadStockCountLines(tx, stockCountId);
    const codes = await unitCodesOf(tx, ports, lines);
    const itemCounts = await itemCountByCount(tx, [stockCountId]);
    const placeRows = await namedPlacesByCount(tx, [stockCountId]);
    return {
      header,
      lines,
      places: placesOf(placeRows, stockCountId),
      itemCount: itemCounts.get(stockCountId) ?? 0,
      lineCount: lines.length,
      countedLineCount: lines.filter((line) => line.countedBase !== null).length,
      codes,
    };
  });
}

/** The count sheet for counters; null when the count is not in the caller's scope. */
export async function readStockCountSheet(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  stockCountId: string,
): Promise<StockCountSheet | null> {
  const found = await readCountDetail(reader, ports, stockCountId);
  if (found === null) {
    return null;
  }
  const { header, lines, places, itemCount, lineCount, countedLineCount, codes } = found;
  return stockCountSheetSchema.parse({
    ...headerFields(header),
    places,
    itemCount,
    lineCount,
    countedLineCount,
    lines: lines.map((line) => {
      const baseUnit = codes.get(line.baseUnitId);
      if (baseUnit === undefined) {
        throw new Error(
          `Count line ${line.countLineId} has base unit ${line.baseUnitId} with no code.`,
        );
      }
      return {
        ...baseFields(line, codes),
        baseUnit,
        expected: header.blind ? null : quantityIn(codes, line.baseUnitId, line.expectedBase),
        counted:
          line.countedValue === null || line.countedUnit === null
            ? null
            : {
                value: plainString(parseDecimal(line.countedValue)),
                unit: line.countedUnit,
              },
      };
    }),
  });
}

/** The variance review for approvers; null when the count is not in the caller's scope. */
export async function readStockCountReview(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  stockCountId: string,
): Promise<StockCountReview | null> {
  const found = await readCountDetail(reader, ports, stockCountId);
  if (found === null) {
    return null;
  }
  const { header, lines, places, itemCount, lineCount, countedLineCount, codes } = found;
  const detailLines = lines.map((line) => {
    const baseUnit = codes.get(line.baseUnitId);
    if (baseUnit === undefined) {
      throw new Error(
        `Count line ${line.countLineId} has base unit ${line.baseUnitId} with no code.`,
      );
    }
    const countedBase = line.countedBase;
    return {
      ...baseFields(line, codes),
      baseUnit,
      expected: quantityIn(codes, line.baseUnitId, line.expectedBase),
      counted: countedBase === null ? null : quantityIn(codes, line.baseUnitId, countedBase),
      variance:
        countedBase === null
          ? null
          : varianceOf({
              expectedBase: line.expectedBase,
              countedBase,
              codes,
              baseUnitId: line.baseUnitId,
            }),
      reserved: quantityIn(codes, line.baseUnitId, line.reservedBase),
    };
  });
  const varianceLineCount = lines.filter(
    (line) => line.countedBase !== null && lineHasVariance(line.expectedBase, line.countedBase),
  ).length;
  return stockCountReviewSchema.parse({
    ...headerFields(header),
    places,
    itemCount,
    lineCount,
    countedLineCount,
    varianceLineCount,
    lines: detailLines,
  });
}
