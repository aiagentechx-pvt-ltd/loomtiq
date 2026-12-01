import {
  stockStatuses,
  stockSummaryQuerySchema,
  stockSummarySchema,
  type StockSummary,
  type StockSummaryRow,
} from '@loomtiq/contracts';
import { addDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { classifyStockState } from '../domain/stock-state';
import { summarizeStock } from '../infra/stock-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

const statusSchema = z.enum(stockStatuses);

/** On-hand totals per state and unit; different units are never added together. */
export async function readStockSummary(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  query: unknown,
): Promise<StockSummary> {
  const parsed = parseQuery(stockSummaryQuerySchema, query);
  const { rules } = ports.stockStates();
  return readInScope(reader, async (tx) => {
    const groups = await summarizeStock(tx, parsed.locationId);
    const unitIds = [...new Set(groups.map((group) => group.baseUnitId))];
    const codes = await ports.unitCodes(tx, unitIds);
    const merged = new Map<string, StockSummaryRow>();
    for (const group of groups) {
      const status = statusSchema.parse(group.status);
      const stateKey = classifyStockState(rules, {
        locationType: group.locationType,
        status,
        statusReason: group.statusReason,
      });
      const unit = codes.get(group.baseUnitId);
      if (unit === undefined) {
        throw new Error(`Base unit ${group.baseUnitId} has no unit code.`);
      }
      const quantity = plainString(parseDecimal(group.quantity));
      const mergeKey = JSON.stringify([stateKey, unit]);
      const existing = merged.get(mergeKey);
      merged.set(mergeKey, {
        stateKey,
        quantity: {
          value: existing ? addDecimal(existing.quantity.value, quantity) : quantity,
          unit,
        },
        stockLineCount: (existing?.stockLineCount ?? 0) + group.stockLineCount,
      });
    }
    return stockSummarySchema.parse({ rows: [...merged.values()] });
  });
}
