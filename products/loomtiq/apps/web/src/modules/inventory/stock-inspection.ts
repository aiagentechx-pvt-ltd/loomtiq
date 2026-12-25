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

/** The ids of the documents of one type that brought stock onto the line, each once. */
function documentIds(movements: readonly LedgerRow[], type: string): string[] {
  const ids = movements
    .filter((movement) => movement.direction === 'in')
    .map((movement) => movement.sourceDocument)
    .filter((document) => document?.type === type)
    .flatMap((document) => document?.id ?? []);
  return [...new Set(ids)];
}

/** The only entry of a list; undefined when there is none, or more than one to choose from. */
function onlyOne<Entry>(entries: readonly Entry[]): Entry | undefined {
  return entries.length === 1 ? entries[0] : undefined;
}

function namesLot(request: WorklistRow, lotCode: string): boolean {
  return [request.lot, ...(request.lots ?? [])].some((lot) => lot.code === lotCode);
}

/** The open requests for the line's item; for its own lot where a request names that lot. */
function requestsFor(line: StockLine, requests: readonly WorklistRow[]): readonly WorklistRow[] {
  const ofItem = requests.filter(
    (request) => request.item.id === line.item.id && !closedStates.includes(request.state),
  );
  const { lot } = line;
  if (lot === null) return ofItem;
  const ofLot = ofItem.filter((request) => namesLot(request, lot.code));
  return ofLot.length > 0 ? ofLot : ofItem;
}

/**
 * The inspection request that decides a line waiting for quality. A line moved to inspection
 * names its request; a received one names its goods receipt, which quality looks the request up by.
 * Undefined when that does not lead to one request.
 */
export async function findInspectionRequestId(
  apis: InspectionLookup,
  line: StockLine,
): Promise<string | undefined> {
  const { rows: movements } = await apis.stock.ledger({
    stockKeyId: line.stockKeyId,
    pageSize: inventoryReadLimits.pageSizeDefault,
  });
  const requestIds = documentIds(movements, inspectionMoveSourceType);
  if (requestIds.length > 0) return onlyOne(requestIds);
  const receiptId = onlyOne(documentIds(movements, RECEIPT_TYPE));
  if (receiptId === undefined) return undefined;

  const worklist = await apis.quality.worklist({
    receiptModule: RECEIPT_MODULE,
    receiptType: RECEIPT_TYPE,
    receiptId,
    pageSize: inventoryReadLimits.pageSizeMax,
  });
  // Another request for the line may be on a later page, so the first page alone cannot name it.
  if (worklist.nextPageToken !== null) return undefined;
  return onlyOne(requestsFor(line, worklist.rows))?.requestId;
}
