import { stockStateLabelsSchema, type StockStateLabels } from '@loomtiq/contracts';
import type { InventoryReadPorts } from './read-deps';

/** The host's resolved pack labels, sorted by order. */
export function readStockStateLabels(ports: InventoryReadPorts): StockStateLabels {
  const { labels } = ports.stockStates();
  return stockStateLabelsSchema.parse({
    states: [...labels].sort((left, right) => left.order - right.order),
  });
}
