import { stockAgeSchema, type StockAge } from '@loomtiq/contracts';
import { daysSince, packagesByBand } from '../domain/stock-age';
import { countPackagesByFirstReceipt, sumStockByBaseUnit } from '../infra/stock-age-queries';
import { quantityIn, unitCodesOf } from './read-quantities';
import { readInScope, type InventoryReadPorts, type InventoryReader } from './read-deps';

/** The branch's stock now by age, in packages, in the bands of the edition's pack. */
export function readStockAge(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  { branchId, businessDate }: { readonly branchId: string; readonly businessDate: string },
): Promise<StockAge> {
  return readInScope(reader, async (tx) => {
    const rules = ports.stockHealth?.();
    const receipts = await countPackagesByFirstReceipt(tx, branchId);
    const totals = await sumStockByBaseUnit(tx, branchId);
    const codes = await unitCodesOf(tx, ports, totals);
    const packagesOfAges = receipts.map(({ firstReceivedOn, packages }) => ({
      ageDays: daysSince(firstReceivedOn, businessDate),
      packages,
    }));
    return stockAgeSchema.parse({
      packages: receipts.reduce((total, { packages }) => total + packages, 0),
      quantities: totals
        .map(({ baseUnitId, onHand }) => quantityIn(codes, baseUnitId, onHand))
        .sort((left, right) => left.unit.localeCompare(right.unit)),
      bands: rules === undefined ? null : packagesByBand(rules.ageBands, packagesOfAges),
      oldAfterDays: rules?.oldAfterDays ?? null,
    });
  });
}
