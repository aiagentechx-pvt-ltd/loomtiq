import {
  inboundBoardPageSchema,
  inboundBoardQuerySchema,
  type InboundBoardPage,
  type InboundBoardQuery,
  type InboundStage,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  countDeclaredPackagesByType,
  countDiscrepanciesByReceipt,
  countExpectedLines,
  findLiveReceiptsOf,
  findPurchaseOrderNumbers,
  pageBoardReceipts,
  type BoardFilter,
} from '../infra/read-queries';
import { boundsOf, businessDateFor } from './arrival-window';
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
  startedAt: Date;
  confirmedAt: Date | null;
  unloadingComplete: boolean;
}

/** A confirmed goods receipt wins; otherwise the newest draft. */
function newestReceipt(receipts: readonly LiveReceipt[]): LiveReceipt | undefined {
  const confirmed = receipts.find((receipt) => receipt.status === 'confirmed');
  return confirmed ?? [...receipts].sort((a, b) => b.id.localeCompare(a.id))[0];
}

function stageOf(receipt: LiveReceipt | undefined): InboundStage {
  if (!receipt) {
    return 'expected';
  }
  if (receipt.status === 'confirmed') {
    return 'confirmed';
  }
  return receipt.unloadingComplete ? 'in_review' : 'unloading';
}

/** The stages the query asks for: one, several, or undefined for all. */
function requestedStages(query: InboundBoardQuery): readonly InboundStage[] | undefined {
  return query.stages ?? (query.stage ? [query.stage] : undefined);
}

/** The filter for the query, with an arrival window turned into dates at the branch's business date. */
function filterOf(query: InboundBoardQuery, businessDate: string): BoardFilter {
  const requested = requestedStages(query);
  const filter: BoardFilter = {
    supplierId: query.supplierId,
    stages: requested,
    search: query.search,
    arrivalFrom: query.arrivalFrom,
    arrivalTo: query.arrivalTo,
  };
  if (!query.arrivalWindow) {
    return filter;
  }
  const bounds = boundsOf(query.arrivalWindow, businessDate);
  if (query.arrivalWindow !== 'overdue') {
    return { ...filter, ...bounds };
  }
  // Only a receipt still expected can be overdue, so overdue with other stages finds nothing.
  const overdueStages = (requested ?? ['expected']).filter((stage) => stage === 'expected');
  return { ...filter, ...bounds, stages: overdueStages };
}

/** Late: expected before the business date and receiving has not started. */
function isLate(expectedArrivalDate: string, stage: InboundStage, businessDate: string): boolean {
  return stage === 'expected' && expectedArrivalDate < businessDate;
}

/** The newest goods receipt, the gate-in and the discrepancy count of each expected receipt, in three queries. */
async function readReceivingFacts(
  caller: PurchasingReadCaller,
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
) {
  const live = await findLiveReceiptsOf(tx, expectedReceiptIds);
  const newestByExpected = new Map(
    expectedReceiptIds.map((id) => [
      id,
      newestReceipt(live.filter((entry) => entry.expectedReceiptId === id)),
    ]),
  );
  const arrivals = await caller.ports.findGateArrivals(tx, expectedReceiptIds);
  const discrepancyCounts = await countDiscrepanciesByReceipt(
    tx,
    [...newestByExpected.values()].flatMap((goods) => goods?.id ?? []),
  );
  return { newestByExpected, arrivals, discrepancyCounts };
}

/** One row per submitted expected receipt, with the stage its newest goods receipt puts it in. */
export async function readInboundBoard(
  caller: PurchasingReadCaller,
  query: unknown,
): Promise<InboundBoardPage> {
  const parsed = parseQuery(inboundBoardQuerySchema, query);
  const afterId = decodeCursor(parsed.pageToken);
  const businessDate = await businessDateFor(caller);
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
    const packageCounts = await countDeclaredPackagesByType(tx, ids);
    const { newestByExpected, arrivals, discrepancyCounts } = await readReceivingFacts(
      caller,
      tx,
      ids,
    );
    const suppliers = await caller.ports.lookupSuppliers(
      tx,
      receipts.map((receipt) => receipt.supplierId),
    );
    return inboundBoardPageSchema.parse({
      rows: receipts.map((receipt) => {
        const goods = newestByExpected.get(receipt.id);
        const stage = stageOf(goods);
        const counts = packageCounts.get(receipt.id) ?? [];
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
          declaredUnitCount: counts.reduce((total, entry) => total + entry.count, 0),
          purchaseOrderNumbers: orderNumbers.get(receipt.id) ?? [],
          packageCounts: counts,
          receivingStartedAt: goods?.startedAt.toISOString() ?? null,
          arrivedAt: arrivals.get(receipt.id)?.gateInAt.toISOString() ?? null,
          confirmedAt: goods?.confirmedAt?.toISOString() ?? null,
          discrepancyCount: goods ? (discrepancyCounts.get(goods.id) ?? 0) : 0,
          isLate: isLate(receipt.expectedArrivalDate, stage, businessDate),
          stage,
        };
      }),
      nextPageToken:
        found.length > parsed.pageSize ? encodeCursor(receipts.at(-1)?.id ?? '') : null,
    });
  });
}
