import { stockMeasuresSchema, type StockMeasures } from '@loomtiq/contracts';
import { countStockMeasures } from '../infra/measure-queries';
import { readInScope, type InventoryReader } from './read-deps';

/** The branch's stock now, in stock lines and packages: how much is held and how much waits. */
export function readStockMeasures(
  reader: InventoryReader,
  branchId: string,
): Promise<StockMeasures> {
  return readInScope(reader, async (tx) =>
    stockMeasuresSchema.parse(await countStockMeasures(tx, branchId)),
  );
}
