import type { AppDatabase } from '@loomtiq/db';
import { resolvePlaceRule } from '../domain/place-rule-resolution';
import { readUnitsAndParents } from '../infra/handling-unit-repository';
import { findStoragePlaces } from '../infra/place-fill-queries';
import { queryInChunks } from '../infra/query-in-chunks';
import { findRulesOfBranches, findStockedKeysAtPlaces } from '../infra/suggestion-queries';
import { rulesByBranch } from './place-rules';
import { usedCounts } from './place-use';

/** How much of a storage place's capacity is in use. */
export interface PlaceFill {
  readonly id: string;
  readonly code: string;
  readonly path: string;
  /** Outermost handling units plus loose stock lines, one each (ADR-0034 D4). */
  readonly used: number;
  readonly capacityUnits: number;
}

/**
 * The storage places of the branches that have a capacity, by path, with what is in use. The
 * capacity is the one that applies, which may come from a place above. The statement count
 * follows the depth of the unit trees and grows by one per chunk of ids, never per place (R23).
 */
export async function readPlaceFill(
  tx: AppDatabase,
  branchIds: readonly string[],
): Promise<PlaceFill[]> {
  const rules = rulesByBranch(await findRulesOfBranches(tx, branchIds));
  const limited = (await findStoragePlaces(tx, branchIds)).flatMap(
    ({ branchId, id, code, path }) => {
      const rule = resolvePlaceRule(path, rules.get(branchId) ?? new Map());
      const capacityUnits = rule?.capacityUnits ?? null;
      return capacityUnits === null ? [] : [{ id, code, path, capacityUnits }];
    },
  );
  const stockedKeys = await queryInChunks(
    limited.map((place) => place.id),
    (placeIds) => findStockedKeysAtPlaces(tx, placeIds),
  );
  const unitIds = new Set(stockedKeys.flatMap((key) => key.handlingUnitId ?? []));
  const units = await queryInChunks([...unitIds], async (chunk) => [
    ...(await readUnitsAndParents(tx, chunk)),
  ]);
  const used = usedCounts(stockedKeys, new Map(units));
  return limited.map((place) => ({ ...place, used: used.get(place.id) ?? 0 }));
}
