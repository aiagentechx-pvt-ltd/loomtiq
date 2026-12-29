import {
  stockGroupPageSchema,
  stockGroupQuerySchema,
  type StockGroup,
  type StockGroupPage,
  type StockGroupQuery,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, parseDecimal, plainString } from '@loomtiq/decimal';

import { z } from 'zod';
import { refusePageToken } from '../domain/page-cursor';
import { groupStock, type StockGroupRow } from '../infra/stock-group-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';
import { quantityIn, unitCodesOf } from './read-quantities';

const cursorSchema = z.object({
  groupBy: z.enum(['item_lot', 'place']),
  key: z.string().min(1),
});

function encodeGroupCursor(groupBy: StockGroupQuery['groupBy'], key: string): string {
  return Buffer.from(JSON.stringify({ groupBy, key })).toString('base64url');
}

function decodeGroupCursor(
  token: string | undefined,
  groupBy: StockGroupQuery['groupBy'],
): string | undefined {
  if (token === undefined) {
    return undefined;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(token, 'base64url').toString());
  } catch {
    return refusePageToken();
  }
  const parsed = cursorSchema.safeParse(decoded);
  if (!parsed.success || parsed.data.groupBy !== groupBy) {
    return refusePageToken();
  }
  return parsed.data.key;
}

function required(value: string | null, what: string): string {
  if (value === null) {
    throw new Error(`A stock group is missing its ${what}.`);
  }
  return value;
}

function groupKey(row: StockGroupRow, groupBy: StockGroupQuery['groupBy']): string {
  if (groupBy === 'place') {
    return `${required(row.locationPath, 'place path')}\0${required(row.locationId, 'place')}`;
  }
  return [
    required(row.itemCode, 'item code'),
    row.lotCode ?? '',
    required(row.itemId, 'item'),
    row.lotId ?? '',
  ].join('\0');
}

function addQuantity(left: string, right: string): string {
  return plainString(parseDecimal(addDecimal(left, right)));

}

function groupsOf(
  rows: readonly StockGroupRow[],
  groupBy: StockGroupQuery['groupBy'],
  unitCodes: ReadonlyMap<string, string>,
): { key: string; group: StockGroup }[] {
  const groups: { key: string; group: StockGroup }[] = [];
  for (const row of rows) {
    const key = groupKey(row, groupBy);
    const quantity = quantityIn(unitCodes, row.baseUnitId, row.onHand);
    const current = groups[groups.length - 1];
    if (current !== undefined && current.key === key) {
      const sameUnit = current.group.quantities.find((entry) => entry.unit === quantity.unit);
      if (sameUnit === undefined) {
        current.group.quantities.push(quantity);
      } else {
        sameUnit.value = addQuantity(sameUnit.value, quantity.value);
      }
      current.group.stockLineCount += row.stockLineCount;
      continue;
    }
    groups.push({ key, group: groupOf(row, groupBy, quantity) });
  }
  for (const entry of groups) {
    entry.group.quantities.sort((left, right) => left.unit.localeCompare(right.unit));
  }
  return groups;
}

function groupOf(
  row: StockGroupRow,
  groupBy: StockGroupQuery['groupBy'],
  quantity: { value: string; unit: string },
): StockGroup {
  if (groupBy === 'place') {
    return {
      groupBy: 'place',
      location: {
        id: required(row.locationId, 'place'),
        code: required(row.locationCode, 'place code'),
        path: required(row.locationPath, 'place path'),
      },
      quantities: [quantity],
      stockLineCount: row.stockLineCount,
    };
  }
  const lotId = row.lotId;
  return {
    groupBy: 'item_lot',
    item: {
      id: required(row.itemId, 'item'),
      code: required(row.itemCode, 'item code'),
      name: required(row.itemName, 'item name'),
    },
    lot:
      lotId === null
        ? null
        : { id: lotId, code: required(row.lotCode, 'lot code') },
    quantities: [quantity],
    stockLineCount: row.stockLineCount,
  };
}

/** Stock grouped by item and lot, or by place. The grouping is one statement. */
export async function readStockGroups(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  query: unknown,
): Promise<StockGroupPage> {
  const parsed = parseQuery(stockGroupQuerySchema, query);
  const afterKey = decodeGroupCursor(parsed.pageToken, parsed.groupBy);
  const { rules } = ports.stockStates();
  return readInScope(reader, async (tx: AppDatabase) => {
    const rows = await groupStock(tx, {
      groupBy: parsed.groupBy,
      search: parsed.search,
      itemId: parsed.itemId,
      variantId: parsed.variantId,
      locationId: parsed.locationId,
      locationType: parsed.locationType,
      status: parsed.status,
      lotId: parsed.lotId,
      state:
        parsed.stateKey === undefined ? undefined : { rules, stateKey: parsed.stateKey },
    });
    const unitCodes = await unitCodesOf(tx, ports, rows);
    const groups = groupsOf(rows, parsed.groupBy, unitCodes).filter(
      (entry) => afterKey === undefined || entry.key > afterKey,
    );
    const page = groups.slice(0, parsed.pageSize);
    const last = page[page.length - 1];
    return stockGroupPageSchema.parse({
      rows: page.map((entry) => entry.group),
      nextPageToken:
        groups.length > parsed.pageSize && last !== undefined
          ? encodeGroupCursor(parsed.groupBy, last.key)
          : null,
    });
  });
}
