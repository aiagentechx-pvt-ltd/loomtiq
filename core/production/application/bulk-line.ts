import type { OrderLineRow, OrderRow } from '../infra/order-repository';
import { itemText } from './item-lookup';

/**
 * Whether a line takes what the order itself makes, to fill the pieces of a packed item. A line of
 * the order's own recipe with the same item does not: that is stock put in.
 */
export const takesBulk = (
  line: Pick<OrderLineRow, 'itemId' | 'variantId' | 'packedOutputNumber'>,
  order: OrderRow,
): boolean => line.packedOutputNumber !== null && itemText(line) === itemText(order);
