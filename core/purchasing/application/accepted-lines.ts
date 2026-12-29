import { addDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { AppDatabase } from '@loomtiq/db';
import {
  acceptedQuantity,
  damagedOrWrongGoods,
  type DiscrepancyLine,
} from '../domain/accepted-quantity';
import { keptOpenQuantity } from '../domain/kept-open';
import { needsInspectionHold } from '../domain/inspection-hold';
import type { DiscrepancyRecord, GoodsReceiptLineRecord } from '../infra/goods-receipt-repository';
import { sumReceivedByOrderLine } from '../infra/goods-receipt-repository';
import type { OrderLineRecord } from '../infra/purchase-order-repository';
import type { StillExpectedByOrderLine } from './still-expected';

const ZERO = '0';

type OrderedLine = Pick<OrderLineRecord, 'id' | 'orderedValue'>;

/** Ordered minus what confirmed receipts accepted, never below zero, by order line. */
export async function openQuantities(
  tx: AppDatabase,
  orderLines: readonly OrderedLine[],
): Promise<Map<string, string>> {
  const received = await sumReceivedByOrderLine(
    tx,
    orderLines.map((line) => line.id),
  );
  return new Map(
    orderLines.map((line) => {
      const open = subtractDecimal(line.orderedValue, received.get(line.id) ?? ZERO);
      return [line.id, open.startsWith('-') ? ZERO : open];
    }),
  );
}

/**
 * The lines of a draft with what is open and what is expected now, which the last save may no longer
 * know. An order line that no expected receipt names is expected to bring all that is open.
 */
export async function withQuantitiesOfNow(
  tx: AppDatabase,
  lines: readonly GoodsReceiptLineRecord[],
  basis: { orderLines: readonly OrderedLine[]; stillExpected: StillExpectedByOrderLine },
): Promise<GoodsReceiptLineRecord[]> {
  const open = await openQuantities(tx, basis.orderLines);
  return lines.map((line) => {
    // Without a visible order line the saved value stays. The confirm refuses such a line; the
    // read throws, because it has no order line to show.
    const openValue = open.get(line.purchaseOrderLineId) ?? line.openValue;
    const expectedValue = basis.stillExpected.get(line.purchaseOrderLineId) ?? openValue;
    return { ...line, openValue, expectedValue };
  });
}

export interface AcceptedLine {
  readonly line: GoodsReceiptLineRecord;
  readonly discrepancies: readonly DiscrepancyRecord[];
  readonly accepted: string;
  readonly holdForInspection: boolean;
}

/** The discrepancies of a line as the rules on quantities take them. */
export function discrepancyLinesOf(discrepancies: readonly DiscrepancyRecord[]): DiscrepancyLine[] {
  return discrepancies.map((entry) => ({
    kind: entry.kind,
    quantity: entry.quantityValue,
    disposition: entry.disposition,
  }));
}

/** Each stored line with its discrepancies and the quantity that gets posted. */
export function acceptedLines(
  lines: readonly GoodsReceiptLineRecord[],
  discrepancies: readonly DiscrepancyRecord[],
): AcceptedLine[] {
  return lines.map((line) => {
    const own = discrepancies.filter((entry) => entry.goodsReceiptLineId === line.id);
    const parts = discrepancyLinesOf(own);
    return {
      line,
      discrepancies: own,
      accepted: acceptedQuantity(line.countedValue, parts),
      holdForInspection: needsInspectionHold(parts),
    };
  });
}

/** The lines of a goods receipt that count this order line, one for each lot. */
export function lotsOfOrderLine(
  entries: readonly AcceptedLine[],
  orderLineId: string,
): AcceptedLine[] {
  return entries.filter(({ line }) => line.purchaseOrderLineId === orderLineId);
}

/** What a goods receipt counts, keeps open and has on record as damaged or wrong of an order line, over all its lots. */
export function sumLotsOfOrderLine(
  entries: readonly AcceptedLine[],
  orderLineId: string,
): { counted: string; keptOpen: string; damagedOrWrong: string } {
  const lots = lotsOfOrderLine(entries, orderLineId);
  const sumOf = (quantityOf: (entry: AcceptedLine) => string) =>
    lots.reduce((total, entry) => addDecimal(total, quantityOf(entry)), ZERO);
  return {
    counted: sumOf(({ line }) => line.countedValue),
    damagedOrWrong: sumOf(({ discrepancies }) =>
      damagedOrWrongGoods(discrepancyLinesOf(discrepancies)),
    ),
    keptOpen: sumOf(({ discrepancies }) => keptOpenQuantity(discrepancyLinesOf(discrepancies))),
  };
}
