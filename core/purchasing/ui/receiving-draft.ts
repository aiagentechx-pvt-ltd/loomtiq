import {
  quantitySchema,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type PurchaseOrderDetail,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import { compareDecimal, parseDecimal } from '@loomtiq/decimal';
import { nullIfBlank } from './new-expected-receipt-logic';
import type { ReceiptNote } from './receipt-note';
import type { ReceivingLineState } from './receiving-line';
import { countedOfOrderLine, lotsOfOrderLine, orderLineIdsOf } from './receiving-lots';
import { closedBeforeOf, partToleranceResult, stillExpectedOf } from './receiving-tolerance';

/**
 * The lines the receiving page opens with: those of the open draft as saved, or of a new one. A line
 * that expects nothing more is left out, unless the open draft already has goods on it.
 */
export function startingLines(
  opened: {
    expected: ExpectedReceiptDetail;
    orders: Map<string, PurchaseOrderDetail>;
    draft: GoodsReceiptDetail | null;
  },
  defaultLocationId: string,
): ReceivingLineState[] {
  const { expected, orders, draft } = opened;
  const savedLineIds = draft?.lines.map((line) => line.purchaseOrderLineId) ?? [];
  const lines = expected.lines.filter(
    (line) =>
      compareDecimal(stillExpectedOf(line).value, '0') > 0 ||
      savedLineIds.includes(line.purchaseOrderLineId),
  );
  const fromExpected = linesFromExpected({ ...expected, lines }, orders, defaultLocationId);
  return draft ? applyDraft(fromExpected, draft) : fromExpected;
}

/** Each line of the expected receipt, counted as all that is still expected at first. */
export function linesFromExpected(
  expected: ExpectedReceiptDetail,
  orders: Map<string, PurchaseOrderDetail>,
  defaultLocationId: string,
): ReceivingLineState[] {
  return expected.lines.map((line) => {
    const expectedQuantity = stillExpectedOf(line);
    const orderLine = orders
      .get(line.purchaseOrder.id)
      ?.lines.find((row) => row.lineId === line.purchaseOrderLineId);
    const row = {
      purchaseOrderLineId: line.purchaseOrderLineId,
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
    };
    return withTolerance(row, [row]);
  });
}

/** The lines as the draft holds them: an order line gets a row for each lot the draft counts of it. */
export function applyDraft(
  lines: ReceivingLineState[],
  draft: GoodsReceiptDetail,
): ReceivingLineState[] {
  return orderLineIdsOf(lines).flatMap((orderLineId) =>
    withSavedLots(lotsOfOrderLine(lines, orderLineId), lotsOfOrderLine(draft.lines, orderLineId)),
  );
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
    toleranceResult: saved.toleranceCheck.result,
    needsApproval: saved.needsApproval,
    openQuantity: saved.toleranceCheck.openQuantity,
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
  const result = partToleranceResult({
    orderLineOpen: next.openQuantity,
    stillExpected: next.expectedQuantity,
    closedBefore: next.closedBefore,
    countedValue: countedOfOrderLine(lines, orderLineId) || '0',
    discrepancies: lotsOfOrderLine(lines, orderLineId).flatMap((lot) => lot.discrepancies),
  });
  return { ...next, toleranceResult: result, needsApproval: result !== 'within' };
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
    if (!hasLotDatesInOrder(line)) return { error: args.expiryBeforeManufacture };
    parsedLines.push({
      lineId: line.lineId,
      purchaseOrderLineId: line.purchaseOrderLineId,
      countedQuantity: counted.data,
      toLocationId: line.toLocationId,
      lot: draftLotOf(line),
      units: [],
      discrepancies: line.discrepancies,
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
