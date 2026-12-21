import {
  stockLineSchema,
  stockPageSchema,
  stockQuerySchema,
  stockStatuses,
  type StockAttribute,
  type StockLine,
  type StockPage,
  type StockQuery,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { decodeStockCursor, encodeStockCursor } from '../domain/page-cursor';
import { classifyStockState, type StockStateRule } from '../domain/stock-state';
import {
  currentAttributesOfHandlingUnits,
  currentAttributesOfLots,
} from '../infra/attribute-queries';
import {
  lastMovementsForKeys,
  loadStockLines,
  pageStockKeyIds,
  type StockLineRow,
} from '../infra/stock-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

const statusSchema = z.enum(stockStatuses);

function unitOf(
  codes: ReadonlyMap<string, string>,
  baseUnitId: string,
  stockKeyId: string,
): string {
  const code = codes.get(baseUnitId);
  if (code === undefined) {
    throw new Error(`Stock key ${stockKeyId} has base unit ${baseUnitId}, which has no unit code.`);
  }
  return code;
}

function quantityOf(value: string, unit: string) {
  return { value: plainString(parseDecimal(value)), unit };
}

/** A column the left join may leave empty, which a stored key's own ids rule out. */
function joined(value: string | null, what: string, stockKeyId: string): string {
  if (value === null) {
    throw new Error(`Stock key ${stockKeyId} names a ${what} that was not found.`);
  }
  return value;
}

function variantOf(row: StockLineRow) {
  if (row.variantId === null) {
    return null;
  }
  return {
    id: row.variantId,
    code: joined(row.variantCode, 'variant', row.stockKeyId),
    label: joined(row.variantLabel, 'variant', row.stockKeyId),
  };
}

function lotOf(row: StockLineRow, attributes: ReadonlyMap<string, readonly StockAttribute[]>) {
  if (row.lotId === null) {
    return null;
  }
  return {
    id: row.lotId,
    code: joined(row.lotCode, 'lot', row.stockKeyId),
    attributes: attributes.get(row.lotId) ?? [],
  };
}

function handlingUnitOf(
  row: StockLineRow,
  attributes: ReadonlyMap<string, readonly StockAttribute[]>,
) {
  if (row.handlingUnitId === null) {
    return null;
  }
  return {
    id: row.handlingUnitId,
    code: joined(row.handlingUnitCode, 'handling unit', row.stockKeyId),
    typeKey: joined(row.handlingUnitTypeKey, 'handling unit', row.stockKeyId),
    attributes: attributes.get(row.handlingUnitId) ?? [],
  };
}

function toStockLine(input: {
  row: StockLineRow;
  rules: readonly StockStateRule[];
  unit: string;
  lastMovementAt: Date;
  lotAttributes: ReadonlyMap<string, readonly StockAttribute[]>;
  unitAttributes: ReadonlyMap<string, readonly StockAttribute[]>;
}): StockLine {
  const status = statusSchema.parse(input.row.status);
  const onHand = quantityOf(input.row.onHand, input.unit);
  const reserved = quantityOf(input.row.reserved, input.unit);
  const freeToPromise = plainString(
    parseDecimal(input.row.onHand).minus(parseDecimal(input.row.reserved)),
  );
  return stockLineSchema.parse({
    stockKeyId: input.row.stockKeyId,
    item: { id: input.row.itemId, code: input.row.itemCode, name: input.row.itemName },
    variant: variantOf(input.row),
    location: {
      id: input.row.locationId,
      code: input.row.locationCode,
      type: input.row.locationType,
      path: input.row.locationPath,
    },
    status,
    statusReason: input.row.statusReason,
    stateKey: classifyStockState(input.rules, {
      locationType: input.row.locationType,
      status,
      statusReason: input.row.statusReason,
    }),
    segment: null,
    onHand,
    reserved,
    availableToPromise: status === 'available' ? quantityOf(freeToPromise, input.unit) : null,
    lot: lotOf(input.row, input.lotAttributes),
    handlingUnit: handlingUnitOf(input.row, input.unitAttributes),
    lastMovementAt: input.lastMovementAt.toISOString(),
  });
}

function presentIds(ids: readonly (string | null)[]): string[] {
  return [...new Set(ids.flatMap((id) => (id === null ? [] : [id])))];
}

/** A stock line with the branch its stock key belongs to. */
export interface StockLineOfBranch {
  readonly line: StockLine;
  readonly branchId: string;
}

/** The stock lines of these keys, in the order of the ids; a key with no on-hand is left out. */
export async function linesForIds(input: {
  tx: AppDatabase;
  ports: InventoryReadPorts;
  stockKeyIds: readonly string[];
  rules: readonly StockStateRule[];
}): Promise<StockLine[]> {
  const found = await linesWithBranchForIds(input);
  return found.map(({ line }) => line);
}

/** `linesForIds`, each line with its stock key's branch; the same statements. */
export async function linesWithBranchForIds(input: {
  tx: AppDatabase;
  ports: InventoryReadPorts;
  stockKeyIds: readonly string[];
  rules: readonly StockStateRule[];
}): Promise<StockLineOfBranch[]> {
  const rows = await loadStockLines(input.tx, input.stockKeyIds);
  const byId = new Map(rows.map((row) => [row.stockKeyId, row]));
  const ordered = input.stockKeyIds.flatMap((id) => {
    const row = byId.get(id);
    return row === undefined ? [] : [row];
  });
  const unitIds = [...new Set(ordered.map((row) => row.baseUnitId))];
  const codes = await input.ports.unitCodes(input.tx, unitIds);
  const lastAt = await lastMovementsForKeys(
    input.tx,
    ordered.map((row) => row.stockKeyId),
  );
  const lotAttributes = await currentAttributesOfLots(
    input.tx,
    presentIds(ordered.map((row) => row.lotId)),
  );
  const unitAttributes = await currentAttributesOfHandlingUnits(
    input.tx,
    presentIds(ordered.map((row) => row.handlingUnitId)),
  );
  return ordered.map((row) => {
    const postedAt = lastAt.get(row.stockKeyId);
    if (postedAt === undefined) {
      throw new Error(`Stock key ${row.stockKeyId} has a balance but no movement.`);
    }
    const line = toStockLine({
      row,
      rules: input.rules,
      unit: unitOf(codes, row.baseUnitId, row.stockKeyId),
      lastMovementAt: postedAt,
      lotAttributes,
      unitAttributes,
    });
    return { line, branchId: row.branchId };
  });
}

async function pageIdsForQuery(input: {
  tx: AppDatabase;
  parsed: StockQuery;
  afterId: string | undefined;
  rules: readonly StockStateRule[];
}): Promise<{ pageIds: string[]; hasMore: boolean }> {
  const { parsed, afterId, rules, tx } = input;
  const found = await pageStockKeyIds(tx, {
    state: parsed.stateKey === undefined ? undefined : { rules, stateKey: parsed.stateKey },
    search: parsed.search,
    itemId: parsed.itemId,
    variantId: parsed.variantId,
    locationId: parsed.locationId,
    locationType: parsed.locationType,
    status: parsed.status,
    afterId,
    limit: parsed.pageSize + 1,
  });
  return {
    hasMore: found.length > parsed.pageSize,
    pageIds: found.slice(0, parsed.pageSize),
  };
}

/** Stock lines in physical locations with on-hand above zero. */
export async function readStock(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  query: unknown,
): Promise<StockPage> {
  const parsed = parseQuery(stockQuerySchema, query);
  const afterId = decodeStockCursor(parsed.pageToken);
  const { rules } = ports.stockStates();
  return readInScope(reader, async (tx) => {
    const { pageIds, hasMore } = await pageIdsForQuery({ tx, parsed, afterId, rules });
    const rows = await linesForIds({ tx, ports, stockKeyIds: pageIds, rules });
    const lastId = pageIds[pageIds.length - 1];
    return stockPageSchema.parse({
      rows,
      nextPageToken: hasMore && lastId !== undefined ? encodeStockCursor(lastId) : null,
    });
  });
}

/** One stock line by key, or null when it is absent or has no on-hand. */
export async function readStockLine(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  stockKeyId: string,
): Promise<StockLine | null> {
  // Not an id: no such line (Postgres would refuse the value with a 500).
  if (!z.uuid().safeParse(stockKeyId).success) {
    return null;
  }
  const { rules } = ports.stockStates();
  return readInScope(reader, async (tx) => {
    const rows = await linesForIds({ tx, ports, stockKeyIds: [stockKeyId], rules });
    return rows[0] ?? null;
  });
}
