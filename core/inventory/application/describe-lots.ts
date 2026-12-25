import type { StockAttribute } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { currentAttributesOfLots } from '../infra/attribute-queries';
import { findLots } from '../infra/lot-repository';

export interface LotDescription {
  readonly code: string;
  readonly manufactureDate: string | null;
  /** The current value of each attribute; only a decimal one has a unit. */
  readonly attributes: readonly StockAttribute[];
}

/**
 * The facts of each lot by lot id, whatever stock is left of it. An id that is unknown or of another
 * tenant is absent.
 */
export async function describeLots(
  tx: AppDatabase,
  lotIds: readonly string[],
): Promise<ReadonlyMap<string, LotDescription>> {
  const lots = await findLots(tx, lotIds);
  const attributes = await currentAttributesOfLots(tx, [...lots.keys()]);
  return new Map(
    [...lots].map(([lotId, { code, manufactureDate }]) => [
      lotId,
      { code, manufactureDate, attributes: attributes.get(lotId) ?? [] },
    ]),
  );
}
