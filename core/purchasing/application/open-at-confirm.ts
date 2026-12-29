import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal } from '@loomtiq/decimal';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import {
  storeOpenQuantities,
  type GoodsReceiptLineRecord,
  type GoodsReceiptRecord,
} from '../infra/goods-receipt-repository';
import {
  findOrderLines,
  lockOrderLines,
  type OrderLineRecord,
} from '../infra/purchase-order-repository';
import { withOpenQuantities } from './accepted-lines';

/**
 * The lines of a draft with what is open on their order lines now, and those order lines. They stay
 * locked until the transaction ends: two drafts of one order line that are confirmed at once are judged one
 * after the other, so they cannot both take the same open quantity.
 */
export async function lockOpenQuantities(
  tx: AppDatabase,
  branchId: string,
  lines: readonly GoodsReceiptLineRecord[],
): Promise<{ lines: GoodsReceiptLineRecord[]; orderLines: OrderLineRecord[] }> {
  const orderLineIds = [...new Set(lines.map((line) => line.purchaseOrderLineId))];
  await lockOrderLines(tx, orderLineIds);
  const orderLines = await findOrderLines(tx, branchId, orderLineIds);
  return { lines: await withOpenQuantities(tx, lines, orderLines), orderLines };
}

/** Keeps the open quantity the confirm judged, so the goods receipt reads the same later. */
export async function recordOpenQuantities(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
  judged: {
    before: readonly GoodsReceiptLineRecord[];
    lines: readonly GoodsReceiptLineRecord[];
    stamp: WriteStamp;
  },
): Promise<AuditedRow[]> {
  const savedLines = new Map(judged.before.map((line) => [line.id, line]));
  const savedOpenOf = ({ id }: GoodsReceiptLineRecord): string => {
    const saved = savedLines.get(id);
    if (!saved) {
      throw new Error(`Goods receipt line ${id} was judged but is not on the draft.`);
    }
    return saved.openValue;
  };
  const changed = judged.lines.filter(
    (line) => compareDecimal(savedOpenOf(line), line.openValue) !== 0,
  );
  if (changed.length === 0) {
    return [];
  }
  await storeOpenQuantities(tx, { receipt, lines: changed, stamp: judged.stamp });
  return changed.map((line) => ({
    entity: 'goods_receipt_line',
    entityId: line.id,
    action: 'update',
    branchId: receipt.branchId,
    fields: [{ field: 'open_value', before: savedOpenOf(line), after: line.openValue }],
  }));
}
