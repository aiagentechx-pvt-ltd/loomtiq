import {
  inspectionMoveSourceType,
  inventoryReadLimits,
  type LedgerRow,
  type StockLine,
  type WorklistRow,
} from '@loomtiq/contracts';
import type { InventoryReadApi } from '@loomtiq/inventory/ui';
import type { QualityReadApi } from '@loomtiq/quality/ui';

const RECEIPT_MODULE = 'purchasing';
const RECEIPT_TYPE = 'goods_receipt';
const closedStates: readonly WorklistRow['state'][] = ['decided', 'cancelled'];

/** The ids of the documents of one type that moved the stock, each once. */
function documentIds(movements: readonly LedgerRow[], type: string): string[] {
  const ids = movements
    .map((movement) => movement.sourceDocument)
    .filter((document) => document?.type === type)
    .flatMap((document) => document?.id ?? []);
  return [...new Set(ids)];
}

/** The only entry of a list; undefined when there is none, or more than one to choose from. */
function onlyOne<Entry>(entries: readonly Entry[]): Entry | undefined {
  return entries.length === 1 ? entries[0] : undefined;
}

/**
 * The inspection request that decides a line waiting for quality. A line moved to inspection
 * names its request; a received one names its goods receipt, which quality looks the request up by.
 * Undefined when that does not lead to one request.
 */
export async function findInspectionRequestId(
  apis: { stock: Pick<InventoryReadApi, 'ledger'>; quality: Pick<QualityReadApi, 'worklist'> },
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
    pageSize: inventoryReadLimits.pageSizeDefault,
  });
  const open = worklist.rows.filter(
    (request) => request.item.id === line.item.id && !closedStates.includes(request.state),
  );
  return onlyOne(open)?.requestId;
}
