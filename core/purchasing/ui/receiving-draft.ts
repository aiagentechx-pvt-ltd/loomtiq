import {
  quantitySchema,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type PurchaseOrderDetail,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import { branchPlainDate } from '@loomtiq/ui/form';
import type { ReceivingLineState } from './receiving-line';
import { toleranceResult } from './receiving-tolerance';

export function linesFromExpected(
  expected: ExpectedReceiptDetail,
  orders: Map<string, PurchaseOrderDetail>,
  defaultLocationId: string,
): ReceivingLineState[] {
  return expected.lines.map((line) => {
    const orderLine = orders
      .get(line.purchaseOrder.id)
      ?.lines.find((row) => row.lineId === line.purchaseOrderLineId);
    const openQuantity = orderLine?.openQuantity ?? line.quantity;
    const result = toleranceResult(openQuantity, line.quantity.value);
    return {
      purchaseOrderLineId: line.purchaseOrderLineId,
      lineId: null,
      item: { code: line.item.code, name: line.item.name },
      expectedQuantity: line.quantity,
      openQuantity,
      countedValue: line.quantity.value,
      lotCode: line.supplierLotCode ?? '',
      toLocationId: defaultLocationId,
      declaredUnits: line.units,
      discrepancies: [],
      toleranceResult: result,
      needsApproval: result !== 'within',
    };
  });
}

export function applyDraft(
  lines: ReceivingLineState[],
  draft: GoodsReceiptDetail,
): ReceivingLineState[] {
  return lines.map((line) => {
    const saved = draft.lines.find((row) => row.purchaseOrderLineId === line.purchaseOrderLineId);
    if (!saved) return line;
    return {
      ...line,
      lineId: saved.lineId,
      countedValue: saved.countedQuantity.value,
      lotCode: saved.lot?.code ?? '',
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
    };
  });
}

/** Photos held by discrepancies; they count against the receipt's limit of photos. */
export function discrepancyPhotoCount(lines: readonly ReceivingLineState[]): number {
  return lines.reduce(
    (total, line) =>
      total + line.discrepancies.reduce((sum, row) => sum + row.photoFileIds.length, 0),
    0,
  );
}

export function withTolerance(next: ReceivingLineState): ReceivingLineState {
  const counted = next.countedValue.trim() || '0';
  const result = toleranceResult(next.openQuantity, counted);
  return { ...next, toleranceResult: result, needsApproval: result !== 'within' };
}

export function buildDraftCommand(args: {
  lines: ReceivingLineState[];
  expected: ExpectedReceiptDetail;
  goodsReceiptId: string | null;
  version: number | null;
  commandId: string;
  timeZone: string;
  invalidQuantity: string;
  /** The receipt's own photos; each discrepancy carries its own. */
  photoFileIds: string[];
}): SaveGoodsReceiptDraftInput | { error: string } {
  const parsedLines = [];
  for (const line of args.lines) {
    const counted = quantitySchema.safeParse({
      value: line.countedValue.trim(),
      unit: line.expectedQuantity.unit,
    });
    if (!counted.success) return { error: args.invalidQuantity };
    parsedLines.push({
      lineId: line.lineId,
      purchaseOrderLineId: line.purchaseOrderLineId,
      countedQuantity: counted.data,
      toLocationId: line.toLocationId,
      lot: line.lotCode.trim() ? { code: line.lotCode.trim(), attributes: [] } : null,
      units: [],
      discrepancies: line.discrepancies,
    });
  }
  return {
    commandId: args.commandId,
    businessDate: branchPlainDate(new Date(), args.timeZone),
    supplierId: args.expected.supplier.id,
    expectedReceiptId: args.expected.id,
    deliveryNoteRef: args.expected.supplierDocumentRef,
    vehicleRef: args.expected.vehicleRef,
    goodsReceiptId: args.goodsReceiptId,
    expectedVersion: args.version,
    photoFileIds: args.photoFileIds,
    lines: parsedLines,
  };
}
