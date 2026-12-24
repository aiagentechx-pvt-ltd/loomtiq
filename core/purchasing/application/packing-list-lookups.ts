import type { MappedRow } from '@loomtiq/migration';
import { sumReceivedByOrderLine } from '../infra/goods-receipt-repository';
import { pageOpenLines, sumDeclaredByOrderLine } from '../infra/open-line-queries';
import type { MatchableOpenLine } from './packing-list-matching';
import { packageCheckUnitCodes } from './packing-list-package-rows';
import { lookupNamedByCodesInChunks } from './purchase-order-import-preview';
import { readEntryUnitsForCaller } from './quantity-decimals';
import { openOf } from './read-purchase-order';
import { named, readInScope, type PurchasingReadCaller } from './read-support';

const openLinePageSize = 500;

/** The open order lines of the supplier at the branch, which the rows are matched to. */
export async function loadOpenLines(
  caller: PurchasingReadCaller,
  search: {
    readonly supplierId: string;
    readonly branchId: string;
    /**
     * The live receipt of the file's document, imported or not. Left out of the declared total, so
     * the save answers with the stored result or "document in use", not "beyond tolerance".
     */
    readonly liveReceiptId: string | null;
  },
): Promise<MatchableOpenLine[]> {
  const { supplierId, branchId, liveReceiptId } = search;
  return readInScope(caller, async (tx) => {
    const lines: MatchableOpenLine[] = [];
    for (let afterId: string | undefined; ;) {
      const found = await pageOpenLines(tx, {
        branchId,
        supplierId,
        afterId,
        limit: openLinePageSize + 1,
      });
      const page = found.slice(0, openLinePageSize);
      if (page.length === 0) break;
      const lineIds = page.map((line) => line.id);
      const received = await sumReceivedByOrderLine(tx, lineIds);
      const declared = await sumDeclaredByOrderLine(tx, lineIds, liveReceiptId);
      const items = await caller.ports.lookupItems(
        tx,
        page.map((line) => line.itemId),
      );
      const units = await caller.ports.lookupUnits(tx, [
        ...new Set(page.map((line) => line.orderedUnit)),
      ]);
      for (const line of page) {
        const unit = units.get(line.orderedUnit);
        lines.push({
          purchaseOrderLineId: line.id,
          purchaseOrderNumber: line.orderNumber ?? '',
          lineNumber: line.lineNumber,
          itemCode: named(items, line.itemId).code,
          orderedUnit: line.orderedUnit,
          openQuantityValue: openOf(line.orderedValue, received.get(line.id) ?? '0'),
          alreadyDeclaredValue: declared.get(line.id) ?? '0',
          unitDecimals: unit?.active === true ? unit.decimals : 0,
          orderedUnitKnown: unit?.active === true,
        });
      }
      if (found.length <= openLinePageSize) break;
      afterId = page.at(-1)?.id;
    }
    return lines;
  });
}

/**
 * The items and units the rows name by code. Weights and attributes are not sent to the external
 * system, so their units are looked up without the entry limit.
 */
export async function lookupItemsAndUnits(
  caller: PurchasingReadCaller,
  branchId: string,
  mapped: readonly MappedRow[],
) {
  const itemCodes = distinctValues(mapped, 'itemCode');
  const unitCodes = distinctValues(mapped, 'unit');
  const itemsByCode = await readInScope(caller, (tx) =>
    lookupNamedByCodesInChunks(caller.ports.lookupItemsByCode, tx, itemCodes),
  );
  const packageUnitCodes = packageCheckUnitCodes(mapped, caller.ports.packageTypes());
  return readInScope(caller, async (tx) => ({
    itemsByCode,
    ...(await readEntryUnitsForCaller(caller, tx, { branchId, unitCodes })),
    packageUnits: await caller.ports.lookupUnits(tx, packageUnitCodes),
  }));
}

/** The distinct non-blank values of one mapped field. */
function distinctValues(mapped: readonly MappedRow[], field: string): string[] {
  return [...new Set(mapped.map((row) => row.values[field]).filter((c): c is string => !!c))];
}
