import { ilike, inArray, or, type SQL, type SQLWrapper } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { MAX_CONTAINMENT_CHAIN } from '../domain/tracking-pack';
import { handlingUnit } from './handling-unit-schema';
import { escapeLikeTerm } from './requestable-item-queries';
import { itemCopy, lot, stockKey } from './schema';

/** The ids of the units whose code matches, or that sit, at most `levelsAbove` deep, in one that does. */
function unitsMatching(tx: AppDatabase, pattern: string, levelsAbove: number): SQLWrapper {
  const unit = alias(handlingUnit, `unit_below_${levelsAbove}`);
  return tx
    .select({ id: unit.id })
    .from(unit)
    .where(
      or(
        ilike(unit.code, pattern),
        levelsAbove > 0
          ? inArray(unit.parentHandlingUnitId, unitsMatching(tx, pattern, levelsAbove - 1))
          : undefined,
      ),
    );
}

/**
 * The item, the lot, the unit or a unit around it holds the text. Units and lots are lists of
 * their own, read once: matched key by key, a large store would look each of them up.
 */
export function matchesSearch(tx: AppDatabase, text: string): SQL | undefined {
  const pattern = `%${escapeLikeTerm(text)}%`;
  return or(
    ilike(itemCopy.code, pattern),
    ilike(itemCopy.name, pattern),
    inArray(stockKey.handlingUnitId, unitsMatching(tx, pattern, MAX_CONTAINMENT_CHAIN - 1)),
    inArray(stockKey.lotId, tx.select({ id: lot.id }).from(lot).where(ilike(lot.code, pattern))),
  );
}
