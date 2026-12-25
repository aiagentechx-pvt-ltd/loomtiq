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

/** The stock named, when it is what the line asks for and lies where the order is made. */
export async function stockForLine(
  tx: AppDatabase,
  ports: ProductionPorts,
  { stockKeyId: named, field, order, line }: NamedStock,
): Promise<StockRecord> {
  const stockKeyId = storedId(named);
  const found = await requirePort(ports.lookupStock, 'lookupStock')(tx, [stockKeyId]);
  const stock = found.get(stockKeyId);
  if (stock === undefined || stock.branchId !== order.branchId) {
    refuseField(field, `This branch has nothing left of stock ${stockKeyId}.`);
  }
  if (stock.itemId !== line.itemId || stock.variantId !== line.variantId) {
    const { stockNotOfLine } = productionFloorErrors;
    const detail = `${itemText(stock)} for line ${line.lineNumber}, ${itemText(line)}`;
    throw new ProductionRefusal(stockNotOfLine, field, detail);
  }
  if (stock.placeId !== order.productionPlaceId) {
    refuseField(field, 'This stock is not at the production place of the order.');
  }
  return stock;
}
