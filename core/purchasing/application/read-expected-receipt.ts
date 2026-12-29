import { expectedReceiptDetailSchema, type ExpectedReceiptDetail } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findGatePassByExpectedReceipt } from '../infra/gate-pass-queries';
import { findOpenDraftId } from '../infra/goods-receipt-repository';
import { expectedReceiptParts } from './expected-receipt-parts';
import { readStillExpected } from './line-progress';
import { stockAttributeOf } from './package-attribute-check';
import { named, quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

type DeclaredPackages = Awaited<ReturnType<typeof expectedReceiptParts>>['declared'];

/** A stored weight pair as a quantity, or null when neither column is set. */
function optionalQuantity(value: string | null, unit: string | null) {
  if (value === null || unit === null) {
    return null;
  }
  return quantityOf(value, unit);
}

/** Packages of one line, in insert order, with attributes reversed to stock shape. */
function unitsOfLine(
  lineId: string,
  packagesByLine: Map<string, DeclaredPackages['packages']>,
  attributesByUnit: Map<string, DeclaredPackages['attributes']>,
) {
  return (packagesByLine.get(lineId) ?? []).map((stored) => ({
    unitId: stored.id,
    label: stored.label,
    typeKey: stored.typeKey,
    lotCode: stored.lotCode,
    quantity: quantityOf(stored.quantityValue, stored.quantityUnit),
    netWeight: optionalQuantity(stored.netWeightValue, stored.netWeightUnit),
    grossWeight: optionalQuantity(stored.grossWeightValue, stored.grossWeightUnit),
    attributes: (attributesByUnit.get(stored.id) ?? []).map(stockAttributeOf),
  }));
}

/** Groups packages and attributes by their parent, each list in insert order. */
function packagesGrouped(found: DeclaredPackages) {
  const attributesByUnit = new Map<string, DeclaredPackages['attributes']>();
  for (const attribute of [...found.attributes].sort((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    const known = attributesByUnit.get(attribute.expectedReceiptUnitId) ?? [];
    known.push(attribute);
    attributesByUnit.set(attribute.expectedReceiptUnitId, known);
  }
  const packagesByLine = new Map<string, DeclaredPackages['packages']>();
  for (const stored of [...found.packages].sort((left, right) => left.id.localeCompare(right.id))) {
    const known = packagesByLine.get(stored.expectedReceiptLineId) ?? [];
    known.push(stored);
    packagesByLine.set(stored.expectedReceiptLineId, known);
  }
  return { packagesByLine, attributesByUnit };
}

/**
 * What is declared, still expected and closed on each line, by the id of the line. A supplier user is
 * not told what was closed: the supplier portal does not show the parts of a delivery.
 */
async function progressByLine(
  tx: AppDatabase,
  expectedReceiptId: string,
  partyId: PurchasingReadCaller['partyId'],
) {
  const { lines } = await readStillExpected(tx, expectedReceiptId);
  return new Map(
    lines.map(({ expectedReceiptLineId, declared, stillExpected, closed, unit }) => [
      expectedReceiptLineId,
      {
        declared: quantityOf(declared, unit),
        stillExpected: quantityOf(stillExpected, unit),
        ...(!partyId && { closed: quantityOf(closed, unit) }),
      },
    ]),
  );
}

export async function readExpectedReceipt(
  caller: PurchasingReadCaller,
  id: string,
): Promise<ExpectedReceiptDetail> {
  return readInScope(caller, async (tx) => {
    const { receipt, lines, heads, declared } = await expectedReceiptParts(tx, id);
    const grouped = packagesGrouped(declared);
    const itemIds = [...new Set(heads.map((head) => head.itemId))];
    const items = await caller.ports.lookupItems(tx, itemIds);
    const trackedByLot = await caller.ports.itemsTrackedByLot(tx, itemIds);
    const suppliers = await caller.ports.lookupSuppliers(tx, [receipt.supplierId]);
    const progress = await progressByLine(tx, id, caller.partyId);
    const newestVisit = (await caller.ports.findGateArrivals(tx, [id])).get(id);
    return expectedReceiptDetailSchema.parse({
      id: receipt.id,
      number: receipt.number,
      version: receipt.version,
      status: receipt.status,
      submittedBy: receipt.submittedBy,
      supplier: named(suppliers, receipt.supplierId),
      expectedArrivalDate: receipt.expectedArrivalDate,
      supplierDocumentRef: receipt.supplierDocumentRef,
      vehicleRef: receipt.vehicleRef,
      replaces: null,
      openGoodsReceiptId: await findOpenDraftId(tx, id),
      // No visit gives undefined, not null, so a receipt without one is not on site.
      vehicleOnSite: newestVisit?.gateOutAt === null,
      gatePassIssued: (await findGatePassByExpectedReceipt(tx, id)) !== null,
      lines: lines.map((line) => {
        const head = heads.find((entry) => entry.id === line.purchaseOrderLineId);
        if (!head) {
          throw new Error(`Order line ${line.purchaseOrderLineId} was not visible.`);
        }
        return {
          lineId: line.id,
          purchaseOrder: { id: head.orderId, number: head.orderNumber },
          purchaseOrderLineId: line.purchaseOrderLineId,
          item: named(items, head.itemId),
          variant: null,
          quantity: quantityOf(line.quantityValue, line.quantityUnit),
          supplierLotCode: line.supplierLotCode,
          trackedByLot: trackedByLot.get(head.itemId) ?? false,
          units: unitsOfLine(line.id, grouped.packagesByLine, grouped.attributesByUnit),
          progress: progress.get(line.id) ?? null,
        };
      }),
    });
  });
}
