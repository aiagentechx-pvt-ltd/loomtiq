import { purchasingCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, parseDecimal, plainString, subtractDecimal } from '@loomtiq/decimal';
import { checkTolerance } from '../domain/receipt-tolerance';
import { sumLiveDeclaredByOrderLine } from '../infra/expected-receipt-repository';
import { sumReceivedByOrderLine } from '../infra/goods-receipt-repository';
import { lockOrderLines } from '../infra/purchase-order-repository';
import { refuseWith } from './errors';

/** One line of a save: the order line it declares against and the quantity it declares. */
export interface DeclaredLine {
  readonly purchaseOrderLineId: string;
  readonly quantity: { readonly value: string; readonly unit: string };
}

/** Ordered minus accepted on confirmed goods receipts, never below zero. */
function openOf(ordered: string, received: string): string {
  const open = subtractDecimal(ordered, received);
  return open.startsWith('-') ? '0' : open;
}

/** The value without the trailing zeros the stored scale adds, for a message. */
const shown = (value: string): string => plainString(parseDecimal(value));

/**
 * Refuses the first line whose quantity, added to what other live expected receipts declare for its
 * order line, is beyond the open quantity and the receipt tolerance. Declaring less passes. The
 * order lines are locked first, so two saves for one line cannot both pass. The contract refuses a
 * save that names one order line twice, so each line stands alone. Three queries however many
 * lines there are.
 */
export async function assertDeclaredWithinTolerance(
  tx: AppDatabase,
  lines: readonly DeclaredLine[],
): Promise<void> {
  const orderLineIds = [...new Set(lines.map((line) => line.purchaseOrderLineId))];
  const ordered = await lockOrderLines(tx, orderLineIds);
  const declaredByOthers = await sumLiveDeclaredByOrderLine(tx, orderLineIds);
  const received = await sumReceivedByOrderLine(tx, orderLineIds);
  lines.forEach((line, index) => {
    const orderLineId = line.purchaseOrderLineId;
    const open = openOf(ordered.get(orderLineId) ?? '0', received.get(orderLineId) ?? '0');
    const alreadyDeclared = declaredByOthers.get(orderLineId) ?? '0';
    const total = addDecimal(alreadyDeclared, line.quantity.value);
    const check = checkTolerance(open, total);
    if (check.result === 'over') {
      refuseWith(
        purchasingCommandErrors.declaredBeyondTolerance,
        `lines.${index}.quantity`,
        `${shown(line.quantity.value)} ${line.quantity.unit} with ${shown(alreadyDeclared)} already declared, ${shown(open)} open, ${check.overPercent} percent over allowed`,
      );
    }
  });
}
