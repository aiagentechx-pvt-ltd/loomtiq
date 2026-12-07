import { memoryPage } from '@loomtiq/ui/form';
import type {
  InboundBoardPage,
  InboundBoardQuery,
  InboundBoardRow,
  InboundSummary,
} from '@loomtiq/contracts';
import type { PurchasingReadApi } from './purchasing-read-api';
import { purchasingSample, purchasingSampleBusinessDate } from './purchasing-sample';

/** A row with no arrival date is outside any date range that is asked for. */
function arrivesInRange(row: InboundBoardRow, query: InboundBoardQuery): boolean {
  if (query.arrivalFrom === undefined && query.arrivalTo === undefined) {
    return true;
  }
  const arrival = row.expectedArrivalDate;
  return (
    arrival !== null &&
    (query.arrivalFrom === undefined || arrival >= query.arrivalFrom) &&
    (query.arrivalTo === undefined || arrival <= query.arrivalTo)
  );
}

function matches(row: InboundBoardRow, query: InboundBoardQuery): boolean {
  return (
    (query.supplierId === undefined || row.supplier.id === query.supplierId) &&
    (query.stage === undefined || row.stage === query.stage) &&
    arrivesInRange(row, query)
  );
}

/** Counts board rows the way the server does for the tile summary (PUR-T00c). */
function summaryOf(rows: readonly InboundBoardRow[], businessDate: string): InboundSummary {
  let expectedToday = 0;
  let overdue = 0;
  let unloading = 0;
  for (const row of rows) {
    if (row.stage === 'unloading') {
      unloading += 1;
    }
    if (row.stage !== 'expected' || row.expectedArrivalDate === null) {
      continue;
    }
    if (row.expectedArrivalDate === businessDate) {
      expectedToday += 1;
    } else if (row.expectedArrivalDate < businessDate) {
      overdue += 1;
    }
  }
  return { businessDate, expectedToday, overdue, unloading };
}

/** In-memory inbound rows for the screen tests and for building screens before the backend exists. */
export class MemoryPurchasingReadApi implements PurchasingReadApi {
  constructor(
    private readonly rows: readonly InboundBoardRow[] = purchasingSample,
    private readonly businessDate: string = purchasingSampleBusinessDate,
  ) {}

  inboundBoard(query: InboundBoardQuery): Promise<InboundBoardPage> {
    const found = this.rows.filter((row) => matches(row, query));
    return Promise.resolve(memoryPage(found, query.pageToken, query.pageSize));
  }

  inboundSummary(): Promise<InboundSummary> {
    return Promise.resolve(summaryOf(this.rows, this.businessDate));
  }
}
