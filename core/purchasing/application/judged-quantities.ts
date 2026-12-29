import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal } from '@loomtiq/decimal';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import {
  storeJudgedQuantities,
  type GoodsReceiptLineRecord,
  type GoodsReceiptRecord,
} from '../infra/goods-receipt-repository';
import {
  findOrderLines,
  lockOrderLines,
  type OrderLineRecord,
} from '../infra/purchase-order-repository';
import { withQuantitiesOfNow } from './accepted-lines';
import type { StillExpectedByOrderLine } from './still-expected';

/**
 * The lines of a draft with what is open and expected now, and their order lines. Those stay
 * locked until the transaction ends: two drafts of one order line that are confirmed at once are
 * judged one after the other, so they cannot both take the same open quantity. The second one sees
 * what the first posted because each statement reads what is committed (READ COMMITTED).
 */
export async function lockQuantitiesOfNow(
  tx: AppDatabase,
  draft: {
    branchId: string;
    lines: readonly GoodsReceiptLineRecord[];
    stillExpected: StillExpectedByOrderLine;
  },
): Promise<{ lines: GoodsReceiptLineRecord[]; orderLines: OrderLineRecord[] }> {
  const { branchId, lines, stillExpected } = draft;
  const orderLineIds = [...new Set(lines.map((line) => line.purchaseOrderLineId))];
  await lockOrderLines(tx, orderLineIds);
  const orderLines = await findOrderLines(tx, branchId, orderLineIds);
  const linesOfNow = await withQuantitiesOfNow(tx, lines, { orderLines, stillExpected });
  return { lines: linesOfNow, orderLines };
}

/** What the confirm changed of a line's quantities, as the audit row says it. */
function changedFields(
  saved: GoodsReceiptLineRecord,
  judged: GoodsReceiptLineRecord,
): AuditedRow['fields'] {
  const quantities = [
    { field: 'expected_value', before: saved.expectedValue, after: judged.expectedValue },
    { field: 'open_value', before: saved.openValue, after: judged.openValue },
  ];
  return quantities.filter(({ before, after }) => compareDecimal(before, after) !== 0);
}

/** Keeps the quantities the confirm judged with, so the goods receipt reads the same later. */
export async function recordJudgedQuantities(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
  judged: {
    before: readonly GoodsReceiptLineRecord[];
    lines: readonly GoodsReceiptLineRecord[];
    stamp: WriteStamp;
  },
): Promise<AuditedRow[]> {
  const savedLines = new Map(judged.before.map((line) => [line.id, line]));
  const changes = judged.lines.flatMap((line) => {
    const saved = savedLines.get(line.id);
    if (!saved) {
      throw new Error(`Goods receipt line ${line.id} was judged but is not on the draft.`);
    }
    const fields = changedFields(saved, line);
    return fields.length === 0 ? [] : [{ line, fields }];
  });
  if (changes.length === 0) {
    return [];
  }
  await storeJudgedQuantities(tx, {
    receipt,
    lines: changes.map(({ line }) => line),
    stamp: judged.stamp,
  });
  return changes.map(({ line, fields }) => ({
    entity: 'goods_receipt_line',
    entityId: line.id,
    action: 'update',
    branchId: receipt.branchId,
    fields,
  }));
}
