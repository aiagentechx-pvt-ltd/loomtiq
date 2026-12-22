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
  type StockedKeyRow,
  type UnitStatusRow,
} from '../infra/suggestion-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

const suggestionsSchema = z.array(putAwaySuggestionSchema);

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** The unit's outermost unit: itself when nothing holds it. */
function outermostOf(unitId: string, units: ReadonlyMap<string, HandlingUnitNode>): string {
  let current = unitId;
  // A chain longer than the units read would be a loop; stopping there keeps the read finite.
  for (let step = 0; step <= units.size; step += 1) {
    const parentId = units.get(current)?.parentHandlingUnitId ?? null;
    if (parentId === null) {
      return current;
    }
    current = parentId;
  }
  throw new Error(`Handling unit ${unitId} sits in a loop of units.`);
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

/** Outermost handling units at each place plus its loose stock lines, one each. */
function usedCounts(
  stockedKeys: readonly StockedKeyRow[],
  units: ReadonlyMap<string, HandlingUnitNode>,
): Map<string, number> {
  const looseLines = new Map<string, number>();
  const outermostUnits = new Map<string, Set<string>>();
  for (const key of stockedKeys) {
    if (key.handlingUnitId === null) {
      looseLines.set(key.locationId, (looseLines.get(key.locationId) ?? 0) + 1);
      continue;
    }
    const atPlace = outermostUnits.get(key.locationId) ?? new Set<string>();
    atPlace.add(outermostOf(key.handlingUnitId, units));
    outermostUnits.set(key.locationId, atPlace);
  }
  const used = new Map(looseLines);
  outermostUnits.forEach((unitIds, placeId) => {
    used.set(placeId, (used.get(placeId) ?? 0) + unitIds.size);
  });
  return used;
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
