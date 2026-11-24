import type {
  LedgerPage,
  LedgerQuery,
  StockLine,
  StockPage,
  StockQuery,
  StockStateLabels,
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
    (query.status === undefined || line.status === query.status) &&
    (query.stateKey === undefined || line.stateKey === query.stateKey)
  );
}

/** In-memory stock for the screen tests and for building screens before the backend exists. */
export class MemoryInventoryReadApi implements InventoryReadApi {
  constructor(private readonly sample: InventorySample = inventorySample) {}

  stockStateLabels(): Promise<StockStateLabels> {
    return Promise.resolve({ states: [...this.sample.labels] });
  }

  stock(query: StockQuery): Promise<StockPage> {
    const found = this.sample.lines.filter((line) => matches(line, query));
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
  }
}
