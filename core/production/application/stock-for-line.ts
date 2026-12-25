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

/** The stock named, wherever it is in the branch, when it is what the line asks for. */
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
  return stock;
}

/** The same, refused unless it lies where the order is made. */
export async function stockAtTheLine(
  tx: AppDatabase,
  ports: ProductionPorts,
  named: NamedStock,
): Promise<StockRecord> {
  const stock = await stockForLine(tx, ports, named);
  if (stock.placeId !== named.order.productionPlaceId) {
    refuseField(named.field, 'This stock is not at the production place of the order.');
  }
  return stock;
}
