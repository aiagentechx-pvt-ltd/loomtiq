import { productionFloorErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { OrderLineRow, OrderRow } from '../infra/order-repository';
import { itemText } from './item-lookup';
import type { ProductionPorts, StockRecord } from './ports';
import { storedId } from './recipe-content';
import { ProductionRefusal, refuseField, requirePort } from './refusal';

interface NamedStock {
  readonly stockKeyId: string;
  /** Where the request names it. */
  readonly field: string;
  readonly order: OrderRow;
  readonly line: OrderLineRow;
}

type StockById = ReadonlyMap<string, StockRecord>;

/** Of the stock looked up, the one named, when it is of this branch and what the line asks for. */
export function stockForLineIn(
  found: StockById,
  { stockKeyId: named, field, order, line }: NamedStock,
): StockRecord {
  const stockKeyId = storedId(named);
  const stock = found.get(stockKeyId);
  if (stock === undefined || stock.branchId !== order.branchId) {
    refuseField(field, `This branch has nothing left of stock ${stockKeyId}.`);
  }
  if (stock.itemId !== line.itemId || stock.variantId !== line.variantId) {
    const { stockNotOfLine } = productionFloorErrors;
    const detail = `${itemText(stock)} for line ${line.lineNumber}, ${itemText(line)}`;
    throw new ProductionRefusal(stockNotOfLine, field, detail);
  }
  return stock;
}

/** The same, refused unless it lies where the order is made. */
export function stockAtTheLineIn(found: StockById, named: NamedStock): StockRecord {
  const stock = stockForLineIn(found, named);
  if (stock.placeId !== named.order.productionPlaceId) {
    refuseField(named.field, 'This stock is not at the production place of the order.');
  }
  return stock;
}

/** The stock of these keys, in one call. */
export const stockByKey = (
  tx: AppDatabase,
  ports: ProductionPorts,
  stockKeyIds: readonly string[],
): Promise<StockById> =>
  requirePort(ports.lookupStock, 'lookupStock')(tx, [...new Set(stockKeyIds.map(storedId))]);

/** The stock named, wherever it is in the branch, when it is what the line asks for. */
export const stockForLine = async (
  tx: AppDatabase,
  ports: ProductionPorts,
  named: NamedStock,
): Promise<StockRecord> => stockForLineIn(await stockByKey(tx, ports, [named.stockKeyId]), named);

/** The same, refused unless it lies where the order is made. */
export const stockAtTheLine = async (
  tx: AppDatabase,
  ports: ProductionPorts,
  named: NamedStock,
): Promise<StockRecord> => stockAtTheLineIn(await stockByKey(tx, ports, [named.stockKeyId]), named);
