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
  acceptedValue,
  claimableShortageValue,
  claimedArrivalsValue,
  claimedShortageValue,
  damagedOrWrongValue,
  dueValue,
  needsSecondPerson,
  recordableExcessValue,
  recordedExcessValue,
  unrecordedExcess,
} from './recorded-discrepancies';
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
type OpenLine = { order: PurchaseOrderDetail; line: PurchaseOrderDetail['lines'][number] };

type ExpectedLine = ExpectedReceiptDetail['lines'][number];

export function nextId(prefix: number, sequence: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(prefix).padStart(2, '0')}${String(sequence).padStart(10, '0')}`;
}

export const fail = writeRefusal;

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
  const damagedOrWrongBefore = line.progress?.damagedOrWrong ?? { value: '0', unit };
  if (counts.length === 0) {
    return {
      declared: line.quantity,
      stillExpected: before,
      closed: alreadyClosed,
      damagedOrWrong: damagedOrWrongBefore,
    };
  }
  const missing = counts.reduce(
    (left, { countedQuantity }) => subtractDecimal(left, countedQuantity.value),
    before.value,
  );
  const discrepancies = counts.flatMap((row) => row.discrepancies);
  const keptOpen = keptOpenValue(discrepancies);
  const shortage = ExactDecimal.max(0, parseDecimal(missing));
  const left = ExactDecimal.min(shortage, parseDecimal(keptOpen));
  const closing = shortage.minus(left);
  return {
    declared: line.quantity,
    stillExpected: { value: plainString(left), unit },
    closed: { value: addDecimal(alreadyClosed.value, plainString(closing)), unit },
    damagedOrWrong: {
      value: addDecimal(damagedOrWrongBefore.value, damagedOrWrongValue(discrepancies)),
      unit,
    },
  };
}

function locationCode(locationId: string): string {
  return receivingSampleLocations.find((row) => row.id === locationId)?.code ?? 'DOCK';
}

interface CountedLot {
  countedQuantity: Quantity;
  discrepancies: readonly Pick<
    GoodsReceiptLine['discrepancies'][number],
    'kind' | 'disposition' | 'quantity'
  >[];
}

/** What a line is judged against now, and the answer; its lots are judged together. */
function judgedNow(
  lots: readonly CountedLot[],
  { line }: OpenLine,
  expected: ExpectedReceiptDetail | undefined,
): Pick<GoodsReceiptLine, 'expectedQuantity' | 'toleranceCheck' | 'needsApproval'> {
  const { openQuantity } = line;
  const expectedLine = expected?.lines.find((row) => row.purchaseOrderLineId === line.lineId);
  const stillExpected = expectedLine ? stillExpectedOf(expectedLine) : null;
  const expectedQuantity = stillExpected ?? openQuantity;
  const discrepancies = lots.flatMap((lot) => lot.discrepancies);
  const closedBefore = expectedLine ? closedBeforeOf(expectedLine) : null;
  const countedValue = sumOfCounts(lots.map(({ countedQuantity }) => countedQuantity.value));
  const result = partToleranceResult({
    orderLineOpen: openQuantity,
    stillExpected,
    closedBefore,
    countedValue,
    discrepancies,
  });
  return {
    expectedQuantity,
    toleranceCheck: {
      openQuantity,
      overPercent: SAMPLE_OVER_PERCENT,
      underPercent: SAMPLE_UNDER_PERCENT,
      approvalBeyond: true,
      result,
    },
    needsApproval: needsSecondPerson({
      countResult: result,
      expectedQuantity,
      openQuantity,
      closedBefore,
      countedValue,
      discrepancies,
    }),
  };
}

/** An open line of a confirmed purchase order, or null. */
export function findOpenLine(
  purchaseOrders: ReadonlyMap<string, PurchaseOrderDetail>,
  purchaseOrderLineId: string,
): OpenLine | null {
  for (const order of purchaseOrders.values()) {
    if (order.status !== 'confirmed') continue;
    const line = order.lines.find((row) => row.lineId === purchaseOrderLineId);
    if (line?.status === 'open') return { order, line };
  }
  return null;
}

/**
 * The stored goods receipt. A draft is judged against what is open and expected now, as the server's
 * `withQuantitiesOfNow` does for a read and a confirm; a line whose order line is no longer open
 * keeps what was saved.
 */
export function goodsReceiptOfNow(
  stored: {
    goodsReceipts: ReadonlyMap<string, GoodsReceiptDetail>;
    expectedReceipts: ReadonlyMap<string, ExpectedReceiptDetail>;
    purchaseOrders: ReadonlyMap<string, PurchaseOrderDetail>;
  },
  goodsReceiptId: string,
): GoodsReceiptDetail | undefined {
  const receipt = stored.goodsReceipts.get(goodsReceiptId);
  if (receipt?.status !== 'draft') return receipt;
  const { expectedReceiptId } = receipt;
  const expected =
    expectedReceiptId === null ? undefined : stored.expectedReceipts.get(expectedReceiptId);
  const lines = receipt.lines.map((line) => {
    const found = findOpenLine(stored.purchaseOrders, line.purchaseOrderLineId);
    if (!found) return line;
    const lots = lotsOfOrderLine(receipt.lines, line.purchaseOrderLineId);
    return { ...line, ...judgedNow(lots, found, expected) };
  });
  return { ...receipt, lines, needsApproval: lines.some((line) => line.needsApproval) };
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
  const discrepancies = lineInput.discrepancies.map((discrepancy) => ({
    discrepancyId: nextId(40, args.nextDiscrepancy()),
    ...discrepancy,
  }));
  const lots = lotsOfOrderLine(args.draftLines, lineInput.purchaseOrderLineId);
  return {
    lineId: lineInput.lineId ?? nextId(30, args.nextLine()),
    lineNumber: index + 1,
    purchaseOrder: { id: found.order.id, number: found.order.number },
    purchaseOrderLineId: lineInput.purchaseOrderLineId,
    item: found.line.item,
    variant: found.line.variant,
    countedQuantity: lineInput.countedQuantity,
    acceptedQuantity: {
      value: acceptedValue(lineInput.countedQuantity.value, discrepancies),
      unit: lineInput.countedQuantity.unit,
    },
    toLocation: { id: lineInput.toLocationId, code: locationCode(lineInput.toLocationId) },
    lot: lineInput.lot,
    units: lineInput.units.map((unit, unitIndex) => ({
      unitId: nextId(50, unitIndex + 1),
      ...unit,
    })),
    discrepancies,
    ...judgedNow(lots, found, expected),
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

/** The texts of the server's confirm, `application/confirmable-lines.ts`. */
const NEEDS_DISCREPANCY = 'A difference from the expected quantity needs a discrepancy.';
const needsExcess = (unrecorded: string) =>
  `More would be accepted than is expected or open on the order line. Record an excess discrepancy for all that is too much: ${unrecorded} more.`;
const claimsTooMuch = (claimed: string, claimable: string) =>
  `More is claimed as short than is missing now: ${claimed} claimed, at most ${claimable} possible. Accept that shortage instead of claiming it, then claim only what is still missing.`;
const excessTooLarge = (recorded: string, recordable: string) =>
  `More is on record as excess than there is above what is due, without the damaged and wrong goods: ${recorded} recorded, at most ${recordable} possible. Correct the count, or remove the entry: goods sent back for another reason are damaged or wrong.`;
const claimsUncounted = (claimed: string, counted: string) =>
  `More goods are claimed as damaged, wrong or excess than this lot counted: ${claimed} claimed, ${counted} counted. Correct the count, or change an entry to Return.`;

/** Mirrors `assertClaimsWereCounted` of the server's confirm: why it refuses the lot, or null. */
function uncountedClaimRefusal({
  countedQuantity,
  discrepancies,
}: GoodsReceiptLine): string | null {
  const { value, unit } = countedQuantity;
  const claimed = claimedArrivalsValue(discrepancies);
  if (compareDecimal(claimed, value) <= 0) return null;
  const inUnit = (quantity: string) => `${plainString(parseDecimal(quantity))} ${unit}`;
  return claimsUncounted(inUnit(claimed), inUnit(value));
}

/** Mirrors `assertExcessAndClaimFit` of the server's confirm: why it refuses, or null. */
function excessOrClaimRefusal(
  { expectedQuantity, toleranceCheck }: GoodsReceiptLine,
  countedValue: string,
  discrepancies: GoodsReceiptLine['discrepancies'],
): string | null {
  const { unit } = expectedQuantity;
  const { openQuantity } = toleranceCheck;
  const due = dueValue(expectedQuantity, openQuantity);
  const accepted = acceptedValue(countedValue, discrepancies);
  const excess = unrecordedExcess({ expectedQuantity, openQuantity, countedValue, discrepancies });
  if (
    toleranceResult({ value: due, unit }, accepted) === 'over' &&
    compareDecimal(excess, '0') > 0
  ) {
    return needsExcess(`${plainString(parseDecimal(excess))} ${unit}`);
  }
  const claimed = plainString(parseDecimal(claimedShortageValue(discrepancies)));
  const claimable = claimableShortageValue(due, { countedValue, discrepancies });
  if (compareDecimal(claimed, claimable) > 0) {
    return claimsTooMuch(`${claimed} ${unit}`, `${claimable} ${unit}`);
  }
  const recorded = plainString(parseDecimal(recordedExcessValue(discrepancies)));
  const recordable = recordableExcessValue(due, { countedValue, discrepancies });
  return compareDecimal(recorded, recordable) > 0
    ? excessTooLarge(`${recorded} ${unit}`, `${recordable} ${unit}`)
    : null;
}

export function confirmDiscrepancyError(receipt: GoodsReceiptDetail) {
  for (const line of receipt.lines) {
    const uncounted = uncountedClaimRefusal(line);
    if (uncounted !== null) return { code: 'WRITE-001', message: uncounted };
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
    const refusal = excessOrClaimRefusal(line, counted, discrepancies);
    if (refusal !== null) return { code: 'WRITE-001', message: refusal };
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
