import { addDecimal } from '@loomtiq/decimal';
import { memoryPage } from '@loomtiq/ui/form';
import type {
  LedgerPage,
  LedgerQuery,
  StockLine,
  StockPage,
  StockQuery,
  StockStateLabels,
  StockSummary,
  StockSummaryQuery,
  StockSummaryRow,
} from '@loomtiq/contracts';
import type { InventoryReadApi } from './inventory-read-api';
import { inventorySample, type InventorySample } from './inventory-sample';

function matches(line: StockLine, query: StockQuery): boolean {
  const search = query.search?.trim().toLowerCase() ?? '';
  const searched =
    search === '' ||
    line.item.code.toLowerCase().includes(search) ||
    line.item.name.toLowerCase().includes(search);
  return (
    searched &&
    (query.locationId === undefined || line.location.id === query.locationId) &&
    (query.locationType === undefined || line.location.type === query.locationType) &&
    (query.status === undefined || line.status === query.status) &&
    (query.stateKey === undefined || line.stateKey === query.stateKey)
  );
}

/** Adds on-hand quantities per state and unit as exact decimals; units are never mixed. */
function summarize(lines: readonly StockLine[], query: StockSummaryQuery): StockSummary {
  const rowsByStateAndUnit = new Map<string, StockSummaryRow>();
  for (const line of lines) {
    if (query.locationId !== undefined && line.location.id !== query.locationId) {
      continue;
    }
    const key = JSON.stringify([line.stateKey, line.onHand.unit]);
    const row = rowsByStateAndUnit.get(key);
    rowsByStateAndUnit.set(key, {
      stateKey: line.stateKey,
      quantity: {
        value: row ? addDecimal(row.quantity.value, line.onHand.value) : line.onHand.value,
        unit: line.onHand.unit,
      },
      stockLineCount: (row?.stockLineCount ?? 0) + 1,
    });
  }
  return { rows: [...rowsByStateAndUnit.values()] };
}

/** In-memory stock for the screen tests and for building screens before the backend exists. */
export class MemoryInventoryReadApi implements InventoryReadApi {
  constructor(private readonly sample: InventorySample = inventorySample) {}

  stockStateLabels(): Promise<StockStateLabels> {
    return Promise.resolve({ states: [...this.sample.labels] });
  }

  stockSummary(query: StockSummaryQuery): Promise<StockSummary> {
    return Promise.resolve(summarize(this.sample.lines, query));
  }

  stock(query: StockQuery): Promise<StockPage> {
    const found = this.sample.lines.filter((line) => matches(line, query));
    return Promise.resolve(memoryPage(found, query.pageToken, query.pageSize));
  }

  stockLine(stockKeyId: string): Promise<StockLine | null> {
    const found = this.sample.lines.find((line) => line.stockKeyId === stockKeyId);
    return Promise.resolve(found ?? null);
  }

  ledger(query: LedgerQuery): Promise<LedgerPage> {
    if (query.stockKeyId === undefined) {
      return Promise.reject(new Error('The sample ledger answers only queries by stockKeyId.'));
    }
    const rows = this.sample.ledger[query.stockKeyId] ?? [];
    return Promise.resolve(memoryPage(rows, query.pageToken, query.pageSize));
  }
}
