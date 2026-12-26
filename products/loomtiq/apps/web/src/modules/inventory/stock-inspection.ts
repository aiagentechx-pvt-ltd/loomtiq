import {
  inspectionMoveSourceType,
  inventoryReadLimits,
  type LedgerRow,
  type StockLine,
  type WorklistRow,
} from '@loomtiq/contracts';
import type { InventoryReadApi } from '@loomtiq/inventory/ui';
import type { QualityReadApi } from '@loomtiq/quality/ui';

/** The reads that lead from a stock line to its inspection request. */
export interface InspectionLookup {
  stock: Pick<InventoryReadApi, 'ledger'>;
  quality: Pick<QualityReadApi, 'worklist'>;
}

const RECEIPT_MODULE = 'purchasing';
const RECEIPT_TYPE = 'goods_receipt';
const closedStates: readonly WorklistRow['state'][] = ['decided', 'cancelled'];

/** The only entry of a list; undefined when there is none, or more than one to choose from. */
function onlyOne<Entry>(entries: readonly Entry[]): Entry | undefined {
  return entries.length === 1 ? entries[0] : undefined;
}

/** The document that brought all of the line's stock; undefined when it came by more than one way. */
function onlySource(movements: readonly LedgerRow[]): LedgerRow['sourceDocument'] | undefined {
  const sources = movements
    .filter((movement) => movement.direction === 'in')
    .map((movement) => movement.sourceDocument);
  return onlyOne([...new Map(sources.map((source) => [source?.id, source])).values()]);
}

/** True when the request is open and for this stock: the item, and the lot or unit of a line with a lot. */
function decides(request: WorklistRow, line: StockLine): boolean {
  if (closedStates.includes(request.state) || request.item.id !== line.item.id) return false;
  if (line.lot === null) return true;
  const stockCodes = [line.lot.code, line.handlingUnit?.code];
  return [request.lot, ...(request.lots ?? [])].some((lot) => stockCodes.includes(lot.code));
}

/**
 * The inspection request that decides a line waiting for quality. A line moved to inspection
 * names its request; a received one names its goods receipt, which quality looks the request up by.
 * Undefined when that does not lead to one request for certain, also when a read has a further page.
 */
export async function findInspectionRequestId(
  apis: InspectionLookup,
  line: StockLine,
): Promise<string | undefined> {
  const ledger = await apis.stock.ledger({
    stockKeyId: line.stockKeyId,
    pageSize: inventoryReadLimits.pageSizeMax,
  });
  if (ledger.nextPageToken !== null) return undefined;
  const source = onlySource(ledger.rows);
  if (source?.type === inspectionMoveSourceType) return source.id ?? undefined;
  if (source?.type !== RECEIPT_TYPE || source.id === null) return undefined;

  const worklist = await apis.quality.worklist({
    receiptModule: RECEIPT_MODULE,
    receiptType: RECEIPT_TYPE,
    receiptId: source.id,
    pageSize: inventoryReadLimits.pageSizeMax,
  });
  if (worklist.nextPageToken !== null) return undefined;
  return onlyOne(worklist.rows.filter((request) => decides(request, line)))?.requestId;
}
