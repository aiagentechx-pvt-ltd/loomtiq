import { and, asc, eq, inArray, sum, type SQL } from 'drizzle-orm';
import { keepOpenDisposition, unpostedDiscrepancyKinds } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  expectedReceiptLine,
  goodsReceipt,
  goodsReceiptDiscrepancy,
  goodsReceiptLine,
} from './schema';

interface DeclaredLine {
  id: string;
  purchaseOrderLineId: string;
  quantityValue: string;
  quantityUnit: string;
}

/**
 * What one part counted, kept open and recorded as damaged or wrong for an order line, over all its
 * goods receipt lines.
 */
interface PartQuantity {
  countedValue: string;
  keptOpenValue: string;
  damagedOrWrongValue: string;
}

/** A confirmed goods receipt of an expected receipt. */
export interface ConfirmedPart {
  goodsReceiptId: string;
  confirmedAt: Date;
  /** The branch's business date; null on receipts confirmed before it was kept. */
  confirmedOn: string | null;
  confirmedBy: string;
  lastSavedBy: string;
  byOrderLine: ReadonlyMap<string, PartQuantity>;
}

/** The lines of an expected receipt as they were declared, in the order they were written. */
export function findDeclaredLinesOf(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<DeclaredLine[]> {
  return tx
    .select({
      id: expectedReceiptLine.id,
      purchaseOrderLineId: expectedReceiptLine.purchaseOrderLineId,
      quantityValue: expectedReceiptLine.quantityValue,
      quantityUnit: expectedReceiptLine.quantityUnit,
    })
    .from(expectedReceiptLine)
    .where(eq(expectedReceiptLine.expectedReceiptId, expectedReceiptId))
    .orderBy(asc(expectedReceiptLine.id));
}

/**
 * The parts of an expected receipt, in the order they were confirmed. A discarded goods receipt is
 * never a part. `updated_by` of a confirmed goods receipt is the person who confirmed it, because
 * the row is not updated again. A supplier session cannot read discrepancies, so this gives
 * `keptOpenValue` and `damagedOrWrongValue` `'0'` there: recompute only in the buyer's command, never
 * in a supplier read. A supplier read uses the stored progress.
 */
export async function findConfirmedPartsOf(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<ConfirmedPart[]> {
  const receipts = await tx
    .select({
      id: goodsReceipt.id,
      confirmedAt: goodsReceipt.confirmedAt,
      confirmedOn: goodsReceipt.confirmedOn,
      confirmedBy: goodsReceipt.updatedBy,
      lastSavedBy: goodsReceipt.lastSavedBy,
    })
    .from(goodsReceipt)
    .where(
      and(
        eq(goodsReceipt.expectedReceiptId, expectedReceiptId),
        eq(goodsReceipt.status, 'confirmed'),
      ),
    )
    .orderBy(asc(goodsReceipt.confirmedAt), asc(goodsReceipt.id));
  if (receipts.length === 0) {
    return [];
  }
  const quantities = await findPartQuantities(
    tx,
    receipts.map(({ id }) => id),
  );
  return receipts.map(({ id, confirmedAt, ...confirmation }) => {
    if (confirmedAt === null) {
      throw new Error(`Goods receipt ${id} is confirmed and has no confirm time.`);
    }
    return {
      goodsReceiptId: id,
      confirmedAt,
      ...confirmation,
      byOrderLine: quantities.get(id) ?? new Map<string, PartQuantity>(),
    };
  });
}

const orderLineOfPart = [goodsReceiptLine.goodsReceiptId, goodsReceiptLine.purchaseOrderLineId];

/** The discrepancies of these parts that `which` picks, summed for each part and order line. */
async function sumDiscrepancies(
  tx: AppDatabase,
  goodsReceiptIds: readonly string[],
  which: SQL,
): Promise<ReadonlyMap<string, string>> {
  const rows = await tx
    .select({
      goodsReceiptId: goodsReceiptLine.goodsReceiptId,
      orderLineId: goodsReceiptLine.purchaseOrderLineId,
      value: sum(goodsReceiptDiscrepancy.quantityValue),
    })
    .from(goodsReceiptDiscrepancy)
    .innerJoin(
      goodsReceiptLine,
      eq(goodsReceiptLine.id, goodsReceiptDiscrepancy.goodsReceiptLineId),
    )
    .where(and(inArray(goodsReceiptLine.goodsReceiptId, [...goodsReceiptIds]), which))
    .groupBy(...orderLineOfPart);
  return new Map(rows.map((row) => [`${row.goodsReceiptId}:${row.orderLineId}`, row.value ?? '0']));
}

/** The counts are summed apart, because a line's discrepancies would repeat its counted quantity. */
async function findPartQuantities(
  tx: AppDatabase,
  goodsReceiptIds: readonly string[],
): Promise<Map<string, Map<string, PartQuantity>>> {
  const counted = await tx
    .select({
      goodsReceiptId: goodsReceiptLine.goodsReceiptId,
      orderLineId: goodsReceiptLine.purchaseOrderLineId,
      value: sum(goodsReceiptLine.countedValue),
    })
    .from(goodsReceiptLine)
    .where(inArray(goodsReceiptLine.goodsReceiptId, [...goodsReceiptIds]))
    .groupBy(...orderLineOfPart);
  const keptOpen = await sumDiscrepancies(
    tx,
    goodsReceiptIds,
    eq(goodsReceiptDiscrepancy.disposition, keepOpenDisposition),
  );
  const damagedOrWrong = await sumDiscrepancies(
    tx,
    goodsReceiptIds,
    inArray(goodsReceiptDiscrepancy.kind, [...unpostedDiscrepancyKinds]),
  );
  const quantities = new Map<string, Map<string, PartQuantity>>();
  for (const { goodsReceiptId, orderLineId, value } of counted) {
    const ofPart = quantities.get(goodsReceiptId) ?? new Map<string, PartQuantity>();
    const lineOfPart = `${goodsReceiptId}:${orderLineId}`;
    ofPart.set(orderLineId, {
      countedValue: value ?? '0',
      keptOpenValue: keptOpen.get(lineOfPart) ?? '0',
      damagedOrWrongValue: damagedOrWrong.get(lineOfPart) ?? '0',
    });
    quantities.set(goodsReceiptId, ofPart);
  }
  return quantities;
}
