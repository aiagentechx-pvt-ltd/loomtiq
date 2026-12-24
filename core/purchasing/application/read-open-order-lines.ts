import {
  openOrderLinePageSchema,
  openOrderLinesQuerySchema,
  openOrderSuppliersSchema,
  purchasingCommandErrors,
  type OpenOrderLinePage,
  type OpenOrderSuppliers,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import { sumReceivedByOrderLine } from '../infra/goods-receipt-repository';
import {
  findSuppliersWithOpenLines,
  pageOpenLines,
  sumDeclaredByOrderLine,
} from '../infra/open-line-queries';
import { PurchasingRefusal, type RefusalDetail } from './errors';
import { readEntryUnitsForCaller } from './quantity-decimals';
import { openOf } from './read-purchase-order';
import {
  decodeCursor,
  encodeCursor,
  named,
  parseQuery,
  quantityOf,
  readInScope,
  type PurchasingReadCaller,
} from './read-support';

/** The branch the clerk records expected receipts at; without one the read is outside scope. */
function activeBranchOf(caller: PurchasingReadCaller): string {
  if (!caller.activeBranchId) {
    throw new AuthError(
      AuthErrorCode.outsideScope,
      'Choose a branch before you pick purchase order lines.',
    );
  }
  return caller.activeBranchId;
}

/** Active suppliers with an open line at the active branch, by name. */
export async function readOpenOrderSuppliers(
  caller: PurchasingReadCaller,
): Promise<OpenOrderSuppliers> {
  const branchId = activeBranchOf(caller);
  return readInScope(caller, async (tx) => {
    const supplierIds = await findSuppliersWithOpenLines(tx, branchId);
    const suppliers = await caller.ports.lookupSuppliers(tx, supplierIds);
    const rows = supplierIds
      .filter((supplierId) => suppliers.get(supplierId)?.active === true)
      .map((supplierId) => named(suppliers, supplierId))
      .sort((a, b) => a.name.localeCompare(b.name));
    return openOrderSuppliersSchema.parse({ rows });
  });
}

/** One supplier's open lines at the active branch: open quantity, declared elsewhere, and the decimals a quantity may have. */
export async function readOpenOrderLines(
  caller: PurchasingReadCaller,
  query: unknown,
): Promise<OpenOrderLinePage> {
  const parsed = parseQuery(openOrderLinesQuerySchema, query);
  const afterId = decodeCursor(parsed.pageToken);
  const branchId = activeBranchOf(caller);
  return readInScope(caller, async (tx) => {
    const found = await pageOpenLines(tx, {
      branchId,
      supplierId: parsed.supplierId,
      afterId,
      limit: parsed.pageSize + 1,
    });
    const lines = found.slice(0, parsed.pageSize);
    const lineIds = lines.map((line) => line.id);
    if (lineIds.length === 0) {
      return openOrderLinePageSchema.parse({ rows: [], nextPageToken: null });
    }
    const received = await sumReceivedByOrderLine(tx, lineIds);
    const declared = await sumDeclaredByOrderLine(tx, lineIds);
    const items = await caller.ports.lookupItems(
      tx,
      lines.map((line) => line.itemId),
    );
    // A unit that is not mapped is still listed: the save refuses its line and no other.
    const { entryUnits: units } = await readEntryUnitsForCaller(caller, tx, {
      branchId,
      unitCodes: lines.map((line) => line.orderedUnit),
    });
    const unknownUnits: RefusalDetail[] = lines
      .filter((line) => units.get(line.orderedUnit)?.active !== true)
      .map((line) => ({
        field: `purchaseOrderLines.${line.id}`,
        detail: `${line.orderedUnit} on line ${line.lineNumber} of order ${line.orderNumber}`,
      }));
    if (unknownUnits.length > 0) {
      throw new PurchasingRefusal(purchasingCommandErrors.unitUnknown, unknownUnits);
    }
    return openOrderLinePageSchema.parse({
      rows: lines.map((line) => ({
        purchaseOrder: { id: line.orderId, number: line.orderNumber },
        purchaseOrderLineId: line.id,
        lineNumber: line.lineNumber,
        item: named(items, line.itemId),
        openQuantity: quantityOf(
          openOf(line.orderedValue, received.get(line.id) ?? '0'),
          line.orderedUnit,
        ),
        declaredOnOtherExpectedReceipts: quantityOf(declared.get(line.id) ?? '0', line.orderedUnit),
        unitDecimals: units.get(line.orderedUnit)?.decimals,
        expectedDate: line.expectedDate,
      })),
      nextPageToken: found.length > parsed.pageSize ? encodeCursor(lines.at(-1)?.id ?? '') : null,
    });
  });
}
