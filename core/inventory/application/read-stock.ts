import {
  stockLineSchema,
  stockPageSchema,
  stockQuerySchema,
  stockStatuses,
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
  lastMovementsForKeys,
  listStockCandidates,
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

function toStockLine(input: {
  row: StockLineRow;
  rules: readonly StockStateRule[];
  unit: string;
  lastMovementAt: Date;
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
    variant: null,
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
    lot: null,
    handlingUnit: null,
    lastMovementAt: input.lastMovementAt.toISOString(),
  });
}

async function linesForIds(input: {
  tx: AppDatabase;
  ports: InventoryReadPorts;
  stockKeyIds: readonly string[];
  rules: readonly StockStateRule[];
}): Promise<StockLine[]> {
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
  return ordered.map((row) => {
    const postedAt = lastAt.get(row.stockKeyId);
    if (postedAt === undefined) {
      throw new Error(`Stock key ${row.stockKeyId} has a balance but no movement.`);
    }
    return toStockLine({
      row,
      rules: input.rules,
      unit: unitOf(codes, row.baseUnitId, row.stockKeyId),
      lastMovementAt: postedAt,
    });
  });
}

async function pageIdsForQuery(input: {
  tx: AppDatabase;
  parsed: StockQuery;
  afterId: string | undefined;
  rules: readonly StockStateRule[];
}): Promise<{ pageIds: string[]; hasMore: boolean }> {
  const { parsed, afterId, rules, tx } = input;
  if (parsed.stateKey === undefined) {
    const found = await pageStockKeyIds(tx, {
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
  const candidates = await listStockCandidates(tx, {
    search: parsed.search,
    itemId: parsed.itemId,
    variantId: parsed.variantId,
    locationId: parsed.locationId,
    locationType: parsed.locationType,
    status: parsed.status,
  });
  const matching = candidates
    .filter((candidate) => {
      const status = statusSchema.parse(candidate.status);
      return (
        classifyStockState(rules, {
          locationType: candidate.locationType,
          status,
          statusReason: candidate.statusReason,
        }) === parsed.stateKey
      );
    })
    .map((candidate) => candidate.id)
    .filter((id) => afterId === undefined || id > afterId);
  return {
    hasMore: matching.length > parsed.pageSize,
    pageIds: matching.slice(0, parsed.pageSize),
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
  const { rules } = ports.stockStates();
  return readInScope(reader, async (tx) => {
    const rows = await linesForIds({ tx, ports, stockKeyIds: [stockKeyId], rules });
    return rows[0] ?? null;
  });
}
