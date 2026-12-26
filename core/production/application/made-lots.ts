import type { AppDatabase } from '@loomtiq/db';
import type { OrderRow } from '../infra/order-repository';
import { documentOf } from './held-order';
import type { LotName, LotOrigin, ProductionPorts } from './ports';
import { refuseField, requirePort } from './refusal';

/** A lot that a line of a report names. */
export interface NamedLot extends LotName {
  /** Where the request names it. */
  readonly field: string;
}

interface LotReading {
  readonly tx: AppDatabase;
  readonly ports: ProductionPorts;
  readonly order: OrderRow;
}

/**
 * Those of the lots named that exist already. One that another document made is refused: a lot tells
 * what one order made, and its date and its results would then speak for output of another. The same
 * order may add to its lot.
 */
export async function requireOwnLots(
  { tx, ports, order }: LotReading,
  named: readonly NamedLot[],
): Promise<readonly LotName[]> {
  if (named.length === 0) {
    return [];
  }
  const lots = named.map(({ itemId, code }) => ({ itemId, code }));
  const stored = await requirePort(ports.lookupLots, 'lookupLots')(tx, lots);
  const { type, id } = documentOf(order);
  const isOwn = ({ madeBy }: LotOrigin) => madeBy?.type === type && madeBy.id === id;
  for (const { field, itemId, code } of named) {
    const lot = stored.find((found) => found.itemId === itemId && found.code === code);
    if (lot !== undefined && !isOwn(lot)) {
      const maker =
        lot.madeBy === null ? 'It is not known what made it' : `${lot.madeBy.code} made it`;
      refuseField(field, `Lot ${code} is not a lot of this order. ${maker}. Name another lot.`);
    }
  }
  return stored;
}
