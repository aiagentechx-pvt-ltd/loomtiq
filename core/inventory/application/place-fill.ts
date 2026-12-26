import type { AppDatabase } from '@loomtiq/db';
import { resolvePlaceRule } from '../domain/place-rule-resolution';
import type { ZonedPlace } from '../domain/zone-fill';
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

/** The storage places of the branches by path, each with the rule that applies, maybe from a place above. */
async function placesWithRules(tx: AppDatabase, branchIds: readonly string[]) {
  const rules = rulesByBranch(await findRulesOfBranches(tx, branchIds));
  const places = await findStoragePlaces(tx, branchIds);
  return places.map(({ branchId, id, code, path }) => {
    const rule = resolvePlaceRule(path, rules.get(branchId) ?? new Map());
    return {
      id,
      code,
      path,
      zoneKey: rule?.zoneKey ?? null,
      capacityUnits: rule?.capacityUnits ?? null,
    };
  });
}

/**
 * What is in use at each place. The statement count follows the depth of the unit trees and grows
 * by one per chunk of ids, never per place (R23).
 */
async function readUsedUnits(
  tx: AppDatabase,
  placeIds: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const stockedKeys = await queryInChunks(placeIds, (chunk) => findStockedKeysAtPlaces(tx, chunk));
  const unitIds = new Set(stockedKeys.flatMap((key) => key.handlingUnitId ?? []));
  const units = await queryInChunks([...unitIds], async (chunk) => [
    ...(await readUnitsAndParents(tx, chunk)),
  ]);
  return usedCounts(stockedKeys, new Map(units));
}

/** The storage places of the branches that have a capacity, by path, with what is in use. */
export async function readPlaceFill(
  tx: AppDatabase,
  branchIds: readonly string[],
): Promise<PlaceFill[]> {
  const limited = (await placesWithRules(tx, branchIds)).flatMap(
    ({ id, code, path, capacityUnits }) =>
      capacityUnits === null ? [] : [{ id, code, path, capacityUnits }],
  );
  const used = await readUsedUnits(
    tx,
    limited.map((place) => place.id),
  );
  return limited.map((place) => ({ ...place, used: used.get(place.id) ?? 0 }));
}

/** Every storage place of the branch with its zone and capacity, and what is in use where it has one. */
export async function readZonedPlaces(tx: AppDatabase, branchId: string): Promise<ZonedPlace[]> {
  const places = await placesWithRules(tx, [branchId]);
  const limitedIds = places.flatMap(({ id, capacityUnits }) =>
    capacityUnits === null ? [] : [id],
  );
  const used = await readUsedUnits(tx, limitedIds);
  return places.map(({ id, zoneKey, capacityUnits }) => ({
    zoneKey,
    capacityUnits,
    used: used.get(id) ?? 0,
  }));
}
