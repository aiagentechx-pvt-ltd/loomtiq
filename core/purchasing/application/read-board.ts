import {
  inboundBoardPageSchema,
  inboundBoardQuerySchema,
  type InboundBoardPage,
} from '@loomtiq/contracts';
import { countExpectedLines, findLiveReceiptsOf, pageBoardReceipts } from '../infra/read-queries';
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

/** One row per submitted expected receipt, with the stage its newest goods receipt puts it in. */
export async function readInboundBoard(
  caller: PurchasingReadCaller,
  query: unknown,
): Promise<InboundBoardPage> {
  const parsed = parseQuery(inboundBoardQuerySchema, query);
  const afterId = decodeCursor(parsed.pageToken);
  return readInScope(caller, async (tx) => {
    const found = await pageBoardReceipts(tx, {
      limit: parsed.pageSize + 1,
      supplierId: parsed.supplierId,
      stage: parsed.stage,
      arrivalFrom: parsed.arrivalFrom,
      arrivalTo: parsed.arrivalTo,
      afterId,
    });
    const receipts = found.slice(0, parsed.pageSize);
    const ids = receipts.map((receipt) => receipt.id);
    const lineCounts = await countExpectedLines(tx, ids);
    const live = await findLiveReceiptsOf(tx, ids);
    const suppliers = await caller.ports.lookupSuppliers(
      tx,
      receipts.map((receipt) => receipt.supplierId),
    );
    return inboundBoardPageSchema.parse({
      rows: receipts.map((receipt) => {
        const goods = newestReceipt(live.filter((entry) => entry.expectedReceiptId === receipt.id));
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
          stage: stageOf(goods),
        };
      }),
      nextPageToken:
        found.length > parsed.pageSize ? encodeCursor(receipts.at(-1)?.id ?? '') : null,
    });
  });
}
