import { z } from 'zod';
import {
  claimReplacementSchema,
  quantitySchema,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type PurchaseOrderDetail,
  type SaveGoodsReceiptDraftInput,
  type SupplierClaim,
} from '@loomtiq/contracts';
import { compareDecimal, parseDecimal } from '@loomtiq/decimal';
import { nullIfBlank } from './new-expected-receipt-logic';
import type { ReceiptNote } from './receipt-note';
import type { ReceivingLineState } from './receiving-line';
import { countedOfOrderLine, lotsOfOrderLine, orderLineIdsOf } from './receiving-lots';
import { closedBeforeOf, partToleranceResult, stillExpectedOf } from './receiving-tolerance';
import { needsSecondPerson } from './recorded-discrepancies';

type PurchaseOrders = ReadonlyMap<string, PurchaseOrderDetail>;

function orderLineOf(orders: PurchaseOrders, purchaseOrderLineId: string) {
  return [...orders.values()]
    .flatMap((order) => order.lines)
    .find((line) => line.lineId === purchaseOrderLineId);
}

/**
 * The lines the receiving page opens with: those of the open draft as saved, or of a new one. A line
 * that expects nothing more is left out, unless the open draft already has goods on it.
 */
export function startingLines(
  opened: {
    expected: ExpectedReceiptDetail;
    orders: PurchaseOrders;
    draft: GoodsReceiptDetail | null;
    openClaims: readonly SupplierClaim[];
  },
  defaultLocationId: string,
): ReceivingLineState[] {
  const { expected, orders, draft, openClaims } = opened;
  const savedLineIds = draft?.lines.map((line) => line.purchaseOrderLineId) ?? [];
  const lines = expected.lines.filter(
    (line) =>
      compareDecimal(stillExpectedOf(line).value, '0') > 0 ||
      savedLineIds.includes(line.purchaseOrderLineId),
  );
  const fromExpected = linesFromExpected({ ...expected, lines }, orders, defaultLocationId);
  const opening =
    draft === null
      ? fromExpected
      : applyDraft(fromExpected, draft).map((line) => ({
          ...line,
          lineNumber: orderLineOf(orders, line.purchaseOrderLineId)?.lineNumber ?? null,
        }));
  return opening.map((line) => ({
    ...line,
    openClaims: lotsOfOrderLine(openClaims, line.purchaseOrderLineId),
  }));
}

/** Each line of the expected receipt, counted as all that is still expected at first. */
export function linesFromExpected(
  expected: ExpectedReceiptDetail,
  orders: PurchaseOrders,
  defaultLocationId: string,
): ReceivingLineState[] {
  return expected.lines.map((line) => {
    const expectedQuantity = stillExpectedOf(line);
    const orderLine = orderLineOf(orders, line.purchaseOrderLineId);
    const row = {
      purchaseOrderLineId: line.purchaseOrderLineId,
      onExpectedReceipt: true,
      purchaseOrderNumber: line.purchaseOrder.number,
      lineNumber: orderLine?.lineNumber ?? null,
      variantLabel: line.variant?.label ?? null,
      lotPosition: null,
      lineId: null,
      item: { code: line.item.code, name: line.item.name },
      expectedQuantity,
      openQuantity: orderLine?.openQuantity ?? line.quantity,
      closedBefore: closedBeforeOf(line),
      countedValue: expectedQuantity.value,
      lotCode: line.supplierLotCode ?? '',
      trackedByLot: line.trackedByLot,
      manufactureDate: null,
      expiryDate: null,
      toLocationId: defaultLocationId,
      declaredUnits: line.units,
      discrepancies: [],
      openClaims: [],
      replacesClaims: [],
    };
    return withTolerance(row, [row]);
  });
}

/**
 * A row for each saved line whose order line only the draft names, so that the next save sends it
 * too. `withSavedLots` then makes the rows of its lots from the first of them.
 */
function linesFromDraftOnly(
  lines: readonly ReceivingLineState[],
  draft: GoodsReceiptDetail,
): ReceivingLineState[] {
  const shownIds = orderLineIdsOf(lines);
  return draft.lines
    .filter((saved) => !shownIds.includes(saved.purchaseOrderLineId))
    .map((saved) => ({
      purchaseOrderLineId: saved.purchaseOrderLineId,
      onExpectedReceipt: false,
      purchaseOrderNumber: saved.purchaseOrder.number,
      // The draft does not carry it; `startingLines` fills it in from the purchase order.
      lineNumber: null,
      variantLabel: saved.variant?.label ?? null,
      item: { code: saved.item.code, name: saved.item.name },
      closedBefore: null,
      trackedByLot: hasLotDates(saved),
      declaredUnits: [],
      openClaims: [],
      lotPosition: null,
      ...savedCountOf(saved),
    }));
}

/**
 * The lines as the draft holds them: an order line gets a row for each lot the draft counts of it.
 * Order lines that only the draft names come after the others.
 */
export function applyDraft(
  lines: ReceivingLineState[],
  draft: GoodsReceiptDetail,
): ReceivingLineState[] {
  const shown = [...lines, ...linesFromDraftOnly(lines, draft)];
  return orderLineIdsOf(shown).flatMap((orderLineId) =>
    withSavedLots(lotsOfOrderLine(shown, orderLineId), lotsOfOrderLine(draft.lines, orderLineId)),
  );
}

function hasLotDates({ lot }: GoodsReceiptDetail['lines'][number]): boolean {
  return Boolean(lot?.manufactureDate) || Boolean(lot?.expiryDate);
}

/** What the draft holds of a line: its count, lot, place and discrepancies, and what it was judged against. */
function savedCountOf(saved: GoodsReceiptDetail['lines'][number]) {
  return {
    lineId: saved.lineId,
    countedValue: saved.countedQuantity.value,
    lotCode: saved.lot?.code ?? '',
    manufactureDate: saved.lot?.manufactureDate ?? null,
    expiryDate: saved.lot?.expiryDate ?? null,
    toLocationId: saved.toLocation.id,
    discrepancies: saved.discrepancies.map((discrepancy) => ({
      kind: discrepancy.kind,
      quantity: discrepancy.quantity,
      reasonCode: discrepancy.reasonCode,
      disposition: discrepancy.disposition,
      note: discrepancy.note,
      photoFileIds: discrepancy.photoFileIds,
    })),
    replacesClaims: saved.replacesClaims.map(({ claimId, quantity }) => ({
      claimId,
      quantityValue: quantity.value,
    })),
    toleranceResult: saved.toleranceCheck.result,
    needsApproval: saved.needsApproval,
    expectedQuantity: saved.expectedQuantity,
    openQuantity: saved.toleranceCheck.openQuantity,
  };
}

/** The rows of one order line, filled from what the draft saved of it; unchanged when it saved none. */
function withSavedLots(
  rows: ReceivingLineState[],
  savedLots: GoodsReceiptDetail['lines'],
): ReceivingLineState[] {
  const [row] = rows;
  if (!row || savedLots.length === 0) return rows;
  return savedLots.map((saved, index) => ({
    ...row,
    lotPosition: savedLots.length === 1 ? null : index + 1,
    // A save drops the dates of an item that is not tracked by lot, so saved dates say that it is.
    trackedByLot: row.trackedByLot || savedLots.some(hasLotDates),
    ...savedCountOf(saved),
  }));
}

function sortedIds(ids: readonly string[]): string {
  return [...ids].sort().join();
}

/**
 * True when the screen holds anything the saved draft does not. A line without an id was never
 * saved. The lines are compared as the saved draft would fill them, so a count the clerk left alone
 * reads as unchanged.
 */
export function hasUnsavedChanges(args: {
  lines: ReceivingLineState[];
  photoFileIds: readonly string[];
  noteText: string;
  saved: GoodsReceiptDetail | null;
}): boolean {
  const { lines, photoFileIds, noteText, saved } = args;
  if (saved === null || lines.some((line) => line.lineId === null)) return true;
  // The server stores the note trimmed, and a blank one as null.
  if (nullIfBlank(noteText) !== saved.note) return true;
  if (sortedIds(photoFileIds) !== sortedIds(saved.photoFileIds)) return true;
  return JSON.stringify(applyDraft(lines, saved)) !== JSON.stringify(lines);
}

/** Photos held by discrepancies; they count against the receipt's limit of photos. */
export function discrepancyPhotoCount(lines: readonly ReceivingLineState[]): number {
  return lines.reduce(
    (total, line) =>
      total + line.discrepancies.reduce((sum, row) => sum + row.photoFileIds.length, 0),
    0,
  );
}

const FULL_PERCENT = 100;

/** How much of the expected quantity is counted, 0 to 100; a count that is not a number is 0. */
export function progressPercent(expectedValue: string, countedValue: string): number {
  try {
    const share = parseDecimal(countedValue.trim()).dividedBy(parseDecimal(expectedValue));
    const percent = share.times(FULL_PERCENT).toNumber();
    return Math.min(FULL_PERCENT, Math.max(0, percent));
  } catch {
    return 0;
  }
}

/** The line judged as its order line: by the sum over all lots that `lines` holds of it. */
export function withTolerance(
  next: Omit<ReceivingLineState, 'toleranceResult' | 'needsApproval'>,
  lines: readonly Pick<
    ReceivingLineState,
    'purchaseOrderLineId' | 'countedValue' | 'discrepancies'
  >[],
): ReceivingLineState {
  const orderLineId = next.purchaseOrderLineId;
  const discrepancies = lotsOfOrderLine(lines, orderLineId).flatMap((lot) => lot.discrepancies);
  const { expectedQuantity, openQuantity, closedBefore } = next;
  const countedValue = countedOfOrderLine(lines, orderLineId) || '0';
  const result = partToleranceResult({
    orderLineOpen: openQuantity,
    stillExpected: expectedQuantity,
    closedBefore,
    countedValue,
    discrepancies,
  });
  const needsApproval = needsSecondPerson({
    countResult: result,
    expectedQuantity,
    openQuantity,
    closedBefore,
    countedValue,
    discrepancies,
  });
  return { ...next, toleranceResult: result, needsApproval };
}

/**
 * The dates stay while the code is edited, so correcting a typing mistake keeps them; the clerk sees
 * them under the line. An emptied code clears them.
 */
export function withLotCode(line: ReceivingLineState, lotCode: string): ReceivingLineState {
  if (lotCode.trim() !== '') return { ...line, lotCode };
  return { ...line, lotCode, manufactureDate: null, expiryDate: null };
}

/** False when the lot would expire before it was made. A missing date has no order. */
export function hasLotDatesInOrder(
  line: Pick<ReceivingLineState, 'manufactureDate' | 'expiryDate'>,
): boolean {
  const { manufactureDate, expiryDate } = line;
  return manufactureDate === null || expiryDate === null || manufactureDate <= expiryDate;
}

function draftLotOf(line: ReceivingLineState): SaveGoodsReceiptDraftInput['lines'][number]['lot'] {
  const code = line.lotCode.trim();
  if (code === '') return null;
  // The screen shows the dates of a tracked item only, and never sends dates the clerk can't see.
  return {
    code,
    attributes: [],
    manufactureDate: line.trackedByLot ? line.manufactureDate : null,
    expiryDate: line.trackedByLot ? line.expiryDate : null,
  };
}

/** The claims these goods replace, as the save sends them. */
function replacementsOf({ replacesClaims, expectedQuantity }: ReceivingLineState) {
  return z.array(claimReplacementSchema).safeParse(
    replacesClaims.map(({ claimId, quantityValue }) => ({
      claimId,
      quantity: { value: quantityValue.trim(), unit: expectedQuantity.unit },
    })),
  );
}

export function buildDraftCommand(args: {
  lines: ReceivingLineState[];
  expected: ExpectedReceiptDetail;
  goodsReceiptId: string | null;
  version: number | null;
  commandId: string;
  invalidQuantity: string;
  expiryBeforeManufacture: string;
  /** The receipt's own photos; each discrepancy carries its own. */
  photoFileIds: string[];
  note: Pick<ReceiptNote, 'text' | 'error'>;
}): SaveGoodsReceiptDraftInput | { error: string } {
  if (args.note.error !== null) return { error: args.note.error };
  const parsedLines = [];
  for (const line of args.lines) {
    const counted = quantitySchema.safeParse({
      value: line.countedValue.trim(),
      unit: line.expectedQuantity.unit,
    });
    if (!counted.success) return { error: args.invalidQuantity };
    const replaced = replacementsOf(line);
    if (!replaced.success) return { error: args.invalidQuantity };
    if (!hasLotDatesInOrder(line)) return { error: args.expiryBeforeManufacture };
    parsedLines.push({
      lineId: line.lineId,
      purchaseOrderLineId: line.purchaseOrderLineId,
      countedQuantity: counted.data,
      toLocationId: line.toLocationId,
      lot: draftLotOf(line),
      units: [],
      discrepancies: line.discrepancies,
      replacesClaims: replaced.data,
    });
  }
  return {
    commandId: args.commandId,
    supplierId: args.expected.supplier.id,
    expectedReceiptId: args.expected.id,
    deliveryNoteRef: args.expected.supplierDocumentRef,
    vehicleRef: args.expected.vehicleRef,
    goodsReceiptId: args.goodsReceiptId,
    expectedVersion: args.version,
    photoFileIds: args.photoFileIds,
    note: nullIfBlank(args.note.text),
    lines: parsedLines,
  };
}
