import { stockAgeSchema, type StockAge } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal } from '@loomtiq/decimal';
import { daysSince, packagesByBand } from '../domain/stock-age';
import { findItemCopies } from '../infra/item-copy-repository';
import { sumStockByItem } from '../infra/measure-queries';
import {
  countPackagesByFirstReceipt,
  findPlacesOutsideWarehouse,
} from '../infra/stock-age-queries';
import { quantityIn } from './read-quantities';
import { readInScope, type InventoryReadPorts, type InventoryReader } from './read-deps';

/** What the branch has in stock: one exact total for each base unit. */
async function quantitiesByBaseUnit(tx: AppDatabase, ports: InventoryReadPorts, branchId: string) {
  const stockOfItems = await sumStockByItem(tx, branchId);
  const itemIds = stockOfItems.map(({ itemId }) => itemId);
  const items = await findItemCopies(tx, itemIds);
  const totals = new Map<string, string>();
  for (const { itemId, onHand } of stockOfItems) {
    const baseUnitId = items.get(itemId)?.baseUnitId;
    if (baseUnitId === undefined) {
      throw new Error(`Item ${itemId} is in stock, but its copy is not stored.`);
    }
    totals.set(baseUnitId, addDecimal(totals.get(baseUnitId) ?? '0', onHand));
  }
  const codes = await ports.unitCodes(tx, [...totals.keys()]);
  return [...totals]
    .map(([baseUnitId, total]) => quantityIn(codes, baseUnitId, total))
    .sort((left, right) => left.unit.localeCompare(right.unit));
}

/** The branch's stock now by age, in packages, in the bands of the edition's pack. */
export function readStockAge(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  { branchId, businessDate }: { readonly branchId: string; readonly businessDate: string },
): Promise<StockAge> {
  return readInScope(reader, async (tx) => {
    const rules = ports.stockHealth?.();
    const places = await findPlacesOutsideWarehouse(tx, branchId);
    const receipts = await countPackagesByFirstReceipt(tx, { branchId, places });
    const packagesOfAges = receipts.map(({ firstReceivedOn, packages }) => ({
      ageDays: daysSince(firstReceivedOn, businessDate),
      packages,
    }));
    return stockAgeSchema.parse({
      packages: receipts.reduce((total, { packages }) => total + packages, 0),
      quantities: await quantitiesByBaseUnit(tx, ports, branchId),
      bands: rules === undefined ? null : packagesByBand(rules.ageBands, packagesOfAges),
      oldAfterDays: rules?.oldAfterDays ?? null,
    });
  });
}
