import { memoryPage } from '@loomtiq/ui/form';
import type { InboundBoardPage, InboundBoardQuery, InboundBoardRow } from '@loomtiq/contracts';
import type { PurchasingReadApi } from './purchasing-read-api';
import { purchasingSample } from './purchasing-sample';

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

/** In-memory inbound rows for the screen tests and for building screens before the backend exists. */
export class MemoryPurchasingReadApi implements PurchasingReadApi {
  constructor(private readonly rows: readonly InboundBoardRow[] = purchasingSample) {}

  inboundBoard(query: InboundBoardQuery): Promise<InboundBoardPage> {
    const found = this.rows.filter((row) => matches(row, query));
    return Promise.resolve(memoryPage(found, query.pageToken, query.pageSize));
  }
}
