import {
  purchasingCommandErrors,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type GoodsReceiptLine,
  type Quantity,
} from '@loomtiq/contracts';
import { addDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import type { PurchasingWriteResult } from './purchasing-read-api';
import { lotsOfOrderLine, sumOfCounts } from './receiving-lots';
import { closedBeforeOf, keptOpenValue, toleranceResult } from './receiving-tolerance';
import {
  closingValue,
  dueValue,
  isUsableTooLittle,
  lostInAllValue,
  lostOfDueValue,
} from './recorded-discrepancies';

function textOf(value: string, unit: string): string {
  return `${plainString(parseDecimal(value))} ${unit}`;
}

/** Mirrors `countCheck` in application/line-tolerance.ts: the cause when the count alone is beyond, or null. */
function countCause(
  count: { countedValue: string; keptOpen: string },
  { openQuantity, stillExpected }: { openQuantity: Quantity; stillExpected: Quantity | null },
): string | null {
  const isOver = toleranceResult(openQuantity, count.countedValue) === 'over';
  const isAgainstOpen = isOver || stillExpected === null;
  const judgedAgainst = isAgainstOpen ? openQuantity : stillExpected;
  const arrivedOrKeptOpen =
    stillExpected === null ? count.countedValue : addDecimal(count.countedValue, count.keptOpen);
  if (!isOver && toleranceResult(judgedAgainst, arrivedOrKeptOpen) !== 'under') return null;
  const { value, unit } = judgedAgainst;
  const basis = isAgainstOpen ? 'open on the order line' : 'expected';
  const keptOpen = parseDecimal(count.keptOpen).isZero()
    ? ''
    : `, ${textOf(count.keptOpen, unit)} kept open`;
  return `the count: ${textOf(count.countedValue, unit)} counted${keptOpen}, ${textOf(value, unit)} ${basis}`;
}

/** The cause that `checkLineTolerance` of the server names for a line that needs a second person. */
function approvalCause(
  receipt: GoodsReceiptDetail,
  line: GoodsReceiptLine,
  expected: ExpectedReceiptDetail | undefined,
): string {
  const { expectedQuantity, toleranceCheck, purchaseOrderLineId } = line;
  const { openQuantity } = toleranceCheck;
  const { unit } = expectedQuantity;
  const lots = lotsOfOrderLine(receipt.lines, purchaseOrderLineId);
  const discrepancies = lots.flatMap((lot) => lot.discrepancies);
  const countedValue = sumOfCounts(lots.map(({ countedQuantity }) => countedQuantity.value));
  const expectedLine = expected?.lines.find(
    (row) => row.purchaseOrderLineId === purchaseOrderLineId,
  );
  const ofCount = countCause(
    { countedValue, keptOpen: keptOpenValue(discrepancies) },
    { openQuantity, stillExpected: expectedLine ? expectedQuantity : null },
  );
  if (ofCount !== null) return ofCount;
  const count = { expectedQuantity, openQuantity, countedValue, discrepancies };
  const closedBefore = expectedLine ? closedBeforeOf(expectedLine) : null;
  const isCountWithin = toleranceCheck.result === 'within';
  if (closedBefore === null || (isCountWithin && isUsableTooLittle(count))) {
    const due = dueValue(expectedQuantity, openQuantity);
    return `short, damaged and wrong goods: ${textOf(lostOfDueValue(count), unit)} of ${textOf(due, unit)} due`;
  }
  const { declared, closed } = closedBefore;
  const ofDeclared = `of ${textOf(declared.value, unit)} declared, over all parts of the delivery`;
  if (!isCountWithin) {
    const short = addDecimal(closed.value, closingValue(count));
    return `the count: ${textOf(short, unit)} short ${ofDeclared}`;
  }
  return `short, damaged and wrong goods: ${textOf(lostInAllValue(count, closedBefore), unit)} ${ofDeclared}`;
}

/** A refusal as the server sends it: the cause follows the message in the field row. */
function refusalWithCause(
  { code, message }: { code: string; message: string },
  { field, cause }: { field: string; cause: string },
): PurchasingWriteResult {
  return {
    ok: false,
    failure: { code, message, fields: [{ field, message: `${message} (${cause})` }] },
  };
}

/** Mirrors `assertApproved` of the server's confirm: why the actor may not confirm the draft, or null. */
export function approvalFailure(
  receipt: GoodsReceiptDetail,
  expected: ExpectedReceiptDetail | undefined,
  actor: { id: string; canApprove: boolean },
): PurchasingWriteResult | null {
  const index = receipt.lines.findIndex((line) => line.needsApproval);
  const line = receipt.lines[index];
  if (line === undefined) return null;
  const refused = { field: `lines.${index}`, cause: approvalCause(receipt, line, expected) };
  if (!actor.canApprove) {
    return refusalWithCause(purchasingCommandErrors.approvalRequired, refused);
  }
  return receipt.lastSavedBy.id === actor.id
    ? refusalWithCause(purchasingCommandErrors.samePersonApproval, refused)
    : null;
}
