import {
  inboundBoardPageSchema,
  inboundBoardQuerySchema,
  inboundStages,
  type InboundBoardPage,
  type InboundBoardQuery,
} from '@loomtiq/contracts';
import {
  countExpectedLines,
  findLiveReceiptsOf,
  findPurchaseOrderNumbers,
  findReceivingStarts,
  pageBoardReceipts,
  type BoardFilter,
} from '../infra/read-queries';
import { boundsOf, businessDateFor, businessDateIfKnown } from './arrival-window';
import {
  decodeCursor,
  encodeCursor,
  named,
  parseQuery,
  readInScope,
  type PurchasingReadCaller,
} from './read-support';

interface LiveReceipt {
  id: string;
  number: string | null;
  status: string;
  expectedReceiptId: string | null;
}

/** A confirmed goods receipt wins; otherwise the newest draft. */
function newestReceipt(receipts: readonly LiveReceipt[]): LiveReceipt | undefined {
  const confirmed = receipts.find((receipt) => receipt.status === 'confirmed');
  return confirmed ?? [...receipts].sort((a, b) => b.id.localeCompare(a.id))[0];
}

function stageOf(receipt: LiveReceipt | undefined): 'expected' | 'unloading' | 'confirmed' {
  if (!receipt) {
    return 'expected';
  }
  return receipt.status === 'confirmed' ? 'confirmed' : 'unloading';
}

type InboundStage = (typeof inboundStages)[number];

/** The stages the query asks for: one, several, or undefined for all. */
function requestedStages(query: InboundBoardQuery): readonly InboundStage[] | undefined {
  return query.stages ?? (query.stage ? [query.stage] : undefined);
}

/** The filter for the query, with an arrival window turned into dates at the branch's business date. */
function filterOf(query: InboundBoardQuery, businessDate: string | null): BoardFilter {
  const requested = requestedStages(query);
  const filter: BoardFilter = {
    supplierId: query.supplierId,
    stages: requested,
    search: query.search,
    arrivalFrom: query.arrivalFrom,
    arrivalTo: query.arrivalTo,
  };
  if (!query.arrivalWindow || businessDate === null) {
    return filter;
  }
  const bounds = boundsOf(query.arrivalWindow, businessDate);
  if (query.arrivalWindow !== 'overdue') {
    return { ...filter, ...bounds };
  }
  const overdueStages = (requested ?? ['expected']).filter((stage) => stage === 'expected');
  return { ...filter, ...bounds, stages: overdueStages };
}

/** Late: expected before the business date and receiving has not started. Unknown without a business date. */
function isLate(expectedArrivalDate: string, stage: string, businessDate: string | null): boolean {
  return businessDate !== null && stage === 'expected' && expectedArrivalDate < businessDate;
}

/** One row per submitted expected receipt, with the stage its newest goods receipt puts it in. */
export async function readInboundBoard(
  caller: PurchasingReadCaller,
  query: unknown,
): Promise<InboundBoardPage> {
  const parsed = parseQuery(inboundBoardQuerySchema, query);
  const afterId = decodeCursor(parsed.pageToken);
  const businessDate = parsed.arrivalWindow
    ? await businessDateFor(caller, 'arrivalWindow')
    : await businessDateIfKnown(caller);
  const filter = filterOf(parsed, businessDate);
  if (filter.stages?.length === 0) {
    return inboundBoardPageSchema.parse({ rows: [], nextPageToken: null });
  }
  return readInScope(caller, async (tx) => {
    const found = await pageBoardReceipts(tx, { ...filter, limit: parsed.pageSize + 1, afterId });
    const receipts = found.slice(0, parsed.pageSize);
    const ids = receipts.map((receipt) => receipt.id);
    const lineCounts = await countExpectedLines(tx, ids);
    const orderNumbers = await findPurchaseOrderNumbers(tx, ids);
    const receivingStarts = await findReceivingStarts(tx, ids);
    const live = await findLiveReceiptsOf(tx, ids);
    const suppliers = await caller.ports.lookupSuppliers(
      tx,
      receipts.map((receipt) => receipt.supplierId),
    );
    return inboundBoardPageSchema.parse({
      rows: receipts.map((receipt) => {
        const goods = newestReceipt(live.filter((entry) => entry.expectedReceiptId === receipt.id));
        const stage = stageOf(goods);
        return {
          expectedReceiptId: receipt.id,
          expectedReceiptNumber: receipt.number,
          goodsReceiptId: goods?.id ?? null,
          goodsReceiptNumber: goods?.number ?? null,
          supplier: named(suppliers, receipt.supplierId),
          expectedArrivalDate: receipt.expectedArrivalDate,
          supplierDocumentRef: receipt.supplierDocumentRef,
          vehicleRef: receipt.vehicleRef,
          lineCount: lineCounts.get(receipt.id) ?? 0,
          declaredUnitCount: 0,
          purchaseOrderNumbers: orderNumbers.get(receipt.id) ?? [],
          // Declared units are not stored yet, so none is declared for any row.
          packageCounts: [],
          receivingStartedAt: receivingStarts.get(receipt.id)?.toISOString() ?? null,
          isLate: isLate(receipt.expectedArrivalDate, stage, businessDate),
          stage,
        };
      }),
      nextPageToken:
        found.length > parsed.pageSize ? encodeCursor(receipts.at(-1)?.id ?? '') : null,
    });
  });
}
