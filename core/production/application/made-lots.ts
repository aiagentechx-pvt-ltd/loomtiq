import type { AppDatabase } from '@loomtiq/db';
import type { OrderRow } from '../infra/order-repository';
import { documentOf, ORDER_DOCUMENT_TYPE } from './held-order';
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
}

/** Which lots a line may add to. */
interface LotRule {
  readonly isAllowed: (lot: LotOrigin) => boolean;
  /** Said of a lot that is not allowed, and what to do instead. */
  readonly words: { readonly refused: string; readonly instead: string };
}

/** Those of the lots named that exist already. One that the rule does not allow is refused, with what made it. */
async function storedLotsOf(
  { tx, ports }: LotReading,
  named: readonly NamedLot[],
  { isAllowed, words }: LotRule,
): Promise<readonly LotName[]> {
  if (named.length === 0) {
    return [];
  }
  const lots = named.map(({ itemId, code }) => ({ itemId, code }));
  const stored = await requirePort(ports.lookupLots, 'lookupLots')(tx, lots);
  for (const { field, itemId, code } of named) {
    const lot = stored.find((found) => found.itemId === itemId && found.code === code);
    if (lot !== undefined && !isAllowed(lot)) {
      const maker =
        lot.madeBy === null ? 'It is not known what made it' : `${lot.madeBy.code} made it`;
      refuseField(field, `Lot ${code} ${words.refused}. ${maker}. ${words.instead}`);
    }
  }
  return stored;
}

/**
 * Those of the lots named that exist already. One that another document made is refused: a lot tells
 * what one order made, and its date and its results would then speak for output of another. The same
 * order may add to its lot.
 */
export function requireOwnLots(
  { order, ...reading }: LotReading & { readonly order: OrderRow },
  named: readonly NamedLot[],
): Promise<readonly LotName[]> {
  const { type, id } = documentOf(order);
  return storedLotsOf(reading, named, {
    isAllowed: ({ madeBy }) => madeBy?.type === type && madeBy.id === id,
    words: { refused: 'is not a lot of this order', instead: 'Name another lot.' },
  });
}

/**
 * Refuses a lot of pieces that production did not make. Pieces have the code of their bulk lot, so
 * any order that packs that lot adds to one lot of pieces (ADR-0039 D6). A receipt or an opening
 * balance with the same code is another lot, of pieces that were not filled from this bulk. Which
 * bulk the other order packed is not looked up.
 */
export async function requireLotsOfProduction(
  reading: LotReading,
  named: readonly NamedLot[],
): Promise<void> {
  await storedLotsOf(reading, named, {
    isAllowed: ({ madeBy }) => madeBy?.type === ORDER_DOCUMENT_TYPE,
    words: {
      refused: 'of the packed item was not made by a production order',
      instead: 'Pack from another lot of bulk.',
    },
  });
}
