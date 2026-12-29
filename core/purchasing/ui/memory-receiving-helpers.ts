import {
  addDecimal,
  compareDecimal,
  ExactDecimal,
  parseDecimal,
  plainString,
  subtractDecimal,
  toFixedString,
} from '@loomtiq/decimal';
import {
  purchasingCommandErrors,
  unpostedDiscrepancyKinds,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type GoodsReceiptLine,
  type PurchaseOrderDetail,
  type Quantity,
  type ReceivedPackages,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import { receivingSampleLocations, receivingSamplePeople } from './purchasing-receiving-sample';
import type { PurchasingWriteResult } from './purchasing-read-api';
import { lotsOfOrderLine, sumOfCounts } from './receiving-lots';
import {
  keptOpenValue,
  closedBeforeOf,
  partToleranceResult,
  SAMPLE_OVER_PERCENT,
  SAMPLE_UNDER_PERCENT,
  stillExpectedOf,
  toleranceResult,
} from './receiving-tolerance';

export type Person = { id: string; name: string };
export type OpenLine = { order: PurchaseOrderDetail; line: PurchaseOrderDetail['lines'][number] };

type ExpectedLine = ExpectedReceiptDetail['lines'][number];

export function nextId(prefix: number, sequence: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(prefix).padStart(2, '0')}${String(sequence).padStart(10, '0')}`;
}

export const fail = writeRefusal;

const removedDispositions: readonly string[] = ['return', 'claim'];

/** Mirrors the server rule in domain/accepted-quantity.ts: short goods never reached the count. */
function isRemovedFromCount(discrepancy: { kind: string; disposition: string }): boolean {
  if (discrepancy.kind === 'short') return false;
  return (
    unpostedDiscrepancyKinds.some((kind) => kind === discrepancy.kind) ||
    removedDispositions.includes(discrepancy.disposition)
  );
}

function acceptedFrom(
  counted: Quantity,
  discrepancies: readonly { kind: string; disposition: string; quantity: Quantity }[],
): Quantity {
  let accepted = counted.value;
  for (const discrepancy of discrepancies.filter(isRemovedFromCount)) {
    accepted = subtractDecimal(accepted, discrepancy.quantity.value);
  }
  return {
    value: compareDecimal(accepted, '0') < 0 ? '0' : plainString(parseDecimal(accepted)),
    unit: counted.unit,
  };
}

/** Packages beyond tolerance whose latest weighing has no reason yet. */
export function reasonsMissingOf(rows: ReceivedPackages['rows']): number {
  return rows.filter(
    (row) =>
      (row.weighing?.result === 'over' || row.weighing?.result === 'under') &&
      row.weighing.reason === null,
  ).length;
}

/** The id of the expected receipt's open draft goods receipt, or null. */
export function openDraftIdOf(
  receipts: Iterable<GoodsReceiptDetail>,
  expectedReceiptId: string,
): string | null {
  for (const receipt of receipts) {
    if (receipt.expectedReceiptId === expectedReceiptId && receipt.status === 'draft') {
      return receipt.id;
    }
  }
  return null;
}

export function personFor(userId: string): Person {
  if (userId === receivingSamplePeople.approver.id) return receivingSamplePeople.approver;
  if (userId === receivingSamplePeople.counter.id) return receivingSamplePeople.counter;
  return { id: userId, name: 'Receiver' };
}

/**
 * What a line has left after one more confirmed part, as domain/line-progress.ts folds it: the
 * shortage that is not kept open will not come. A part that does not count the line leaves it as it was.
 */
export function progressAfterPart(
  line: ExpectedLine,
  part: Pick<GoodsReceiptDetail, 'lines'>,
): NonNullable<ExpectedLine['progress']> {
  const counts = part.lines.filter((row) => row.purchaseOrderLineId === line.purchaseOrderLineId);
  const before = stillExpectedOf(line);
  const { unit } = line.quantity;
  const alreadyClosed = line.progress?.closed ?? { value: '0', unit };
  if (counts.length === 0) {
    return { declared: line.quantity, stillExpected: before, closed: alreadyClosed };
  }
  const missing = counts.reduce(
    (left, { countedQuantity }) => subtractDecimal(left, countedQuantity.value),
    before.value,
  );
  const keptOpen = keptOpenValue(counts.flatMap(({ discrepancies }) => discrepancies));
  const shortage = ExactDecimal.max(0, parseDecimal(missing));
  const left = ExactDecimal.min(shortage, parseDecimal(keptOpen));
  const closing = shortage.minus(left);
  return {
    declared: line.quantity,
    stillExpected: { value: plainString(left), unit },
    closed: { value: addDecimal(alreadyClosed.value, plainString(closing)), unit },
  };
}

function locationCode(locationId: string): string {
  return receivingSampleLocations.find((row) => row.id === locationId)?.code ?? 'DOCK';
}

export function draftLineFromInput(args: {
  lineInput: SaveGoodsReceiptDraftInput['lines'][number];
  /** All lines of the draft: the lots of one order line are judged together. */
  draftLines: SaveGoodsReceiptDraftInput['lines'];
  index: number;
  found: OpenLine;
  expected: ExpectedReceiptDetail | undefined;
  nextDiscrepancy: () => number;
  nextLine: () => number;
}): GoodsReceiptLine {
  const { lineInput, index, found, expected } = args;
  const openQuantity = found.line.openQuantity;
  const discrepancies = lineInput.discrepancies.map((discrepancy) => ({
    discrepancyId: nextId(40, args.nextDiscrepancy()),
    ...discrepancy,
  }));
  const expectedLine = expected?.lines.find(
    (row) => row.purchaseOrderLineId === lineInput.purchaseOrderLineId,
  );
  const stillExpected = expectedLine ? stillExpectedOf(expectedLine) : null;
  const lots = lotsOfOrderLine(args.draftLines, lineInput.purchaseOrderLineId);
  const result = partToleranceResult({
    orderLineOpen: openQuantity,
    stillExpected,
    closedBefore: expectedLine ? closedBeforeOf(expectedLine) : null,
    countedValue: sumOfCounts(lots.map(({ countedQuantity }) => countedQuantity.value)),
    discrepancies: lots.flatMap((lot) => lot.discrepancies),
  });
  return {
    lineId: lineInput.lineId ?? nextId(30, args.nextLine()),
    lineNumber: index + 1,
    purchaseOrder: { id: found.order.id, number: found.order.number },
    purchaseOrderLineId: lineInput.purchaseOrderLineId,
    item: found.line.item,
    variant: found.line.variant,
    expectedQuantity: stillExpected ?? openQuantity,
    countedQuantity: lineInput.countedQuantity,
    acceptedQuantity: acceptedFrom(lineInput.countedQuantity, discrepancies),
    toLocation: { id: lineInput.toLocationId, code: locationCode(lineInput.toLocationId) },
    lot: lineInput.lot,
    units: lineInput.units.map((unit, unitIndex) => ({
      unitId: nextId(50, unitIndex + 1),
      ...unit,
    })),
    discrepancies,
    toleranceCheck: {
      openQuantity,
      overPercent: SAMPLE_OVER_PERCENT,
      underPercent: SAMPLE_UNDER_PERCENT,
      approvalBeyond: true,
      result,
    },
    needsApproval: result !== 'within',
  };
}

function scaleOf(value: string): number {
  const dot = value.indexOf('.');
  return dot < 0 ? 0 : value.length - dot - 1;
}

export function applyReceivedProgress(found: OpenLine, accepted: Quantity): void {
  const places = Math.max(
    scaleOf(found.line.receivedQuantity.value),
    scaleOf(accepted.value),
    scaleOf(found.line.orderedQuantity.value),
  );
  const receivedValue = toFixedString(
    parseDecimal(found.line.receivedQuantity.value).plus(parseDecimal(accepted.value)),
    places,
  );
  const openRaw = parseDecimal(found.line.orderedQuantity.value).minus(parseDecimal(receivedValue));
  const openValue = openRaw.isNegative()
    ? toFixedString(parseDecimal('0'), places)
    : toFixedString(openRaw, places);
  found.line.receivedQuantity = {
    value: receivedValue,
    unit: found.line.receivedQuantity.unit,
  };
  found.line.openQuantity = {
    value: openValue,
    unit: found.line.openQuantity.unit,
  };
  found.order.receiptProgress = progressOf(found.order);
}

/** The shape the server sends: the generic invalid-request message, with the reason in the field row. */
function samePersonRefusal(): PurchasingWriteResult {
  return {
    ok: false,
    failure: {
      code: 'WRITE-001',
      message: 'The request is not valid.',
      fields: [
        { field: 'goodsReceiptId', message: purchasingCommandErrors.samePersonApproval.message },
      ],
    },
  };
}

export function approvalFailure(
  receipt: GoodsReceiptDetail,
  actorId: string,
  canApprove: boolean,
): PurchasingWriteResult | null {
  if (!receipt.needsApproval) return null;
  if (receipt.lastSavedBy.id === actorId) return samePersonRefusal();
  if (!canApprove) return fail(purchasingCommandErrors.approvalRequired);
  return null;
}

function sumDiscrepancies(
  lots: readonly GoodsReceiptLine[],
  isWanted: (entry: GoodsReceiptLine['discrepancies'][number]) => boolean,
): string {
  const wanted = lots.flatMap((lot) => lot.discrepancies).filter(isWanted);
  return wanted.reduce((total, { quantity }) => addDecimal(total, quantity.value), '0');
}

/** Mirrors `acceptsTooMuchUnexplained` in domain/line-difference.ts. */
function acceptsTooMuchUnexplained(limit: Quantity, lots: readonly GoodsReceiptLine[]): boolean {
  const accepted = acceptedOfLots(lots);
  if (toleranceResult(limit, accepted) !== 'over') return false;
  const postedExcess = sumDiscrepancies(
    lots,
    (entry) => entry.kind === 'excess' && !isRemovedFromCount(entry),
  );
  return compareDecimal(postedExcess, subtractDecimal(accepted, limit.value)) < 0;
}

/** Mirrors `claimsMoreThanMissing` in domain/line-difference.ts. */
function claimsMoreThanMissing(expected: Quantity, lots: readonly GoodsReceiptLine[]): boolean {
  const claimed = sumDiscrepancies(
    lots,
    (entry) => entry.kind === 'short' && entry.disposition === 'claim',
  );
  const notAccepted = subtractDecimal(expected.value, acceptedOfLots(lots));
  const keptOpen = keptOpenValue(lots.flatMap((lot) => lot.discrepancies));
  const missing = subtractDecimal(notAccepted, keptOpen);
  return compareDecimal(claimed, '0') > 0 && compareDecimal(claimed, missing) > 0;
}

function acceptedOfLots(lots: readonly GoodsReceiptLine[]): string {
  return sumOfCounts(lots.map(({ acceptedQuantity }) => acceptedQuantity.value));
}

/** The texts of the server's confirm, `application/confirmable-lines.ts`. */
const NEEDS_DISCREPANCY = 'A difference from the expected quantity needs a discrepancy.';
const NEEDS_EXCESS =
  'More would be accepted than is expected or open on the order line. Record an excess discrepancy for all that is too much.';
const CLAIMS_TOO_MUCH =
  'More is claimed as short than is missing now. Accept the shortage instead of claiming it, or discard the draft and count again.';

export function confirmDiscrepancyError(receipt: GoodsReceiptDetail) {
  for (const line of receipt.lines) {
    const lots = lotsOfOrderLine(receipt.lines, line.purchaseOrderLineId);
    const counted = sumOfCounts(lots.map(({ countedQuantity }) => countedQuantity.value));
    const discrepancies = lots.flatMap((lot) => lot.discrepancies);
    const isDifferent = compareDecimal(counted, line.expectedQuantity.value) !== 0;
    if (isDifferent && discrepancies.length === 0) {
      return { code: 'WRITE-001', message: NEEDS_DISCREPANCY };
    }
    if (
      isDifferent &&
      line.toleranceCheck.result === 'under' &&
      !discrepancies.some((row) => row.kind === 'short')
    ) {
      return { code: 'WRITE-001', message: NEEDS_DISCREPANCY };
    }
    if (
      [line.expectedQuantity, line.toleranceCheck.openQuantity].some((limit) =>
        acceptsTooMuchUnexplained(limit, lots),
      )
    ) {
      return { code: 'WRITE-001', message: NEEDS_EXCESS };
    }
    if (claimsMoreThanMissing(line.expectedQuantity, lots)) {
      return { code: 'WRITE-001', message: CLAIMS_TOO_MUCH };
    }
  }
  return null;
}

function progressOf(order: PurchaseOrderDetail): PurchaseOrderDetail['receiptProgress'] {
  const open = order.lines.filter((line) => line.status === 'open');
  if (open.every((line) => compareDecimal(line.receivedQuantity.value, '0') === 0)) {
    return 'not_received';
  }
  if (open.every((line) => compareDecimal(line.openQuantity.value, '0') === 0)) {
    return 'fully_received';
  }
  return 'partly_received';
}
