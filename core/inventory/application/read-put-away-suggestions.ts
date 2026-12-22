import { putAwaySuggestionQuerySchema, putAwaySuggestionSchema } from '@loomtiq/contracts';
import type { PutAwaySuggestion } from '@loomtiq/contracts';
import { z } from 'zod';
import { resolvePlaceRule, type PlaceRuleSetting } from '../domain/place-rule-resolution';
import type { PlaceZone } from '../domain/place-zone';
import {
  suggestPlaces,
  type PlaceSuggestion,
  type SuggestionPlace,
  type SuggestionUnit,
} from '../domain/suggest-place';
import {
  readNestedUnits,
  readUnitsAndParents,
  type HandlingUnitNode,
} from '../infra/handling-unit-repository';
import {
  findCandidatePlaces,
  findRulesOfBranches,
  findStatusesInUnits,
  findStockedKeysAtPlaces,
  findUnitsInBranches,
  type BranchRuleRow,
  type CandidatePlaceRow,
  type UnitStatusRow,
} from '../infra/suggestion-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';
import { usedCounts } from './place-use';

const suggestionsSchema = z.array(putAwaySuggestionSchema);

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** Every status in the tree of each asked unit: its own stock and that of the units nested in it. */
function statusesOfTrees(
  askedIds: readonly string[],
  units: ReadonlyMap<string, HandlingUnitNode>,
  statusRows: readonly UnitStatusRow[],
): Map<string, Set<string>> {
  const treesOfAsked = new Map(askedIds.map((id) => [id, new Set<string>()]));
  for (const { handlingUnitId, status } of statusRows) {
    let current: string | null = handlingUnitId;
    for (let step = 0; current !== null && step <= units.size; step += 1) {
      treesOfAsked.get(current)?.add(status);
      current = units.get(current)?.parentHandlingUnitId ?? null;
    }
  }
  return treesOfAsked;
}

function rulesByBranch(rows: readonly BranchRuleRow[]): Map<string, Map<string, PlaceRuleSetting>> {
  const byBranch = new Map<string, Map<string, PlaceRuleSetting>>();
  for (const { branchId, path, zoneKey, capacityUnits } of rows) {
    const rules = byBranch.get(branchId) ?? new Map<string, PlaceRuleSetting>();
    rules.set(path, { zoneKey, capacityUnits });
    byBranch.set(branchId, rules);
  }
  return byBranch;
}

function suggestionPlaceOf(input: {
  readonly place: CandidatePlaceRow;
  readonly rules: ReadonlyMap<string, PlaceRuleSetting>;
  readonly zonesKnown: boolean;
  readonly used: number;
}): SuggestionPlace {
  const { place, rules, zonesKnown, used } = input;
  const rule = resolvePlaceRule(place.path, rules);
  return {
    id: place.id,
    code: place.code,
    path: place.path,
    zoneKey: zonesKnown ? (rule?.zoneKey ?? null) : null,
    capacityUnits: rule?.capacityUnits ?? null,
    used,
  };
}

/**
 * A place for each asked handling unit, read-only (ADR-0034 D5): the first active leaf storage
 * place of the unit's branch, in path order, whose zone takes every status in the unit's tree,
 * that has room and that no count freezes. Units of branches the caller cannot see get no
 * entry. `without` names places to skip. Without the pack's `placeZones` no zone is known, so
 * zones are ignored, as the put-away posting ignores them. The statement count follows the
 * depth of the unit trees, never the number of units or places (R23).
 */
export async function readPutAwaySuggestions(
  reader: InventoryReader,
  ports: Pick<InventoryReadPorts, 'placeZones'>,
  query: unknown,
): Promise<PutAwaySuggestion[]> {
  const parsed = parseQuery(putAwaySuggestionQuerySchema, query);
  const zones: readonly PlaceZone[] | undefined = ports.placeZones?.().zones;
  const skipped = new Set(parsed.without);
  const askedIds = uniqueIds(parsed.handlingUnitIds);
  const { branchIds: scopeBranchIds } = await reader.resolver.resolve(reader.auth);
  return readInScope(reader, async (tx) => {
    const asked = await findUnitsInBranches(tx, {
      handlingUnitIds: askedIds,
      branchIds: scopeBranchIds,
    });
    if (asked.size === 0) {
      return [];
    }
    const nested = await readNestedUnits(tx, [...asked.keys()]);
    const statusRows = await findStatusesInUnits(tx, [...asked.keys(), ...nested.keys()]);
    const statuses = statusesOfTrees([...asked.keys()], new Map([...asked, ...nested]), statusRows);
    const branchIds = uniqueIds([...asked.values()].map((unit) => unit.branchId));
    const places = (await findCandidatePlaces(tx, branchIds)).filter(
      (place) => !skipped.has(place.id),
    );
    const rules = rulesByBranch(await findRulesOfBranches(tx, branchIds));
    const stockedKeys = await findStockedKeysAtPlaces(
      tx,
      places.map((place) => place.id),
    );
    const placedUnits = await readUnitsAndParents(
      tx,
      uniqueIds(stockedKeys.flatMap((key) => key.handlingUnitId ?? [])),
    );
    const used = usedCounts(stockedKeys, placedUnits);
    const suggestions = new Map<string, PlaceSuggestion>();
    for (const branchId of branchIds) {
      const unitsOfBranch: SuggestionUnit[] = askedIds
        .filter((id) => asked.get(id)?.branchId === branchId)
        .map((handlingUnitId) => ({
          handlingUnitId,
          statuses: [...(statuses.get(handlingUnitId) ?? [])],
        }));
      const placesOfBranch = places
        .filter((place) => place.branchId === branchId)
        .map((place) =>
          suggestionPlaceOf({
            place,
            rules: rules.get(branchId) ?? new Map(),
            zonesKnown: zones !== undefined,
            used: used.get(place.id) ?? 0,
          }),
        );
      suggestPlaces(unitsOfBranch, placesOfBranch, zones ?? []).forEach((suggestion) =>
        suggestions.set(suggestion.handlingUnitId, suggestion),
      );
    }
    return suggestionsSchema.parse(askedIds.flatMap((id) => suggestions.get(id) ?? []));
  });
}
