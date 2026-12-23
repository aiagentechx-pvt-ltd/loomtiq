import { placeRuleErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { resolvePlaceRule, type PlaceRuleSetting } from '../domain/place-rule-resolution';
import { zoneTakesStatuses } from '../domain/place-zone';
import type { LocationRecord } from '../infra/location-repository';
import { findPlaceRulesAtPaths } from '../infra/place-rule-repository';
import type { BranchRuleRow } from '../infra/suggestion-queries';
import { refuseWith } from './line-support';
import type { MoveLineDraft } from './move-stock';
import type { InventoryPorts } from './ports';
import type { PostingLookups } from './posting-lookups';

/** Only moves that choose where stock is kept answer to a zone; capacity never refuses (ADR-0034 D4). */
const ZONE_CHECKED_MOVEMENTS: readonly string[] = ['put_away', 'transfer'];

const PATH_SEPARATOR = '/';

/** A place a move puts stock into, the statuses it puts there, and the field a refusal names. */
interface ZoneTarget {
  readonly field: string;
  readonly place: LocationRecord;
  readonly statuses: readonly string[];
}

/** The path itself, then each ancestor's path up to the root. */
export function pathsToRoot(path: string): string[] {
  const paths = [path];
  let cut = path.lastIndexOf(PATH_SEPARATOR);
  // A separator at the start has no ancestor before it; stopping there also ends the loop.
  while (cut > 0) {
    paths.push(path.slice(0, cut));
    cut = path.lastIndexOf(PATH_SEPARATOR, cut - 1);
  }
  return paths;
}

/** Each branch's rules by place path, for `resolvePlaceRule`: one path can repeat across branches. */
export function rulesByBranch(
  rows: readonly BranchRuleRow[],
): Map<string, Map<string, PlaceRuleSetting>> {
  const byBranch = new Map<string, Map<string, PlaceRuleSetting>>();
  for (const { branchId, path, zoneKey, capacityUnits } of rows) {
    const rules = byBranch.get(branchId) ?? new Map<string, PlaceRuleSetting>();
    rules.set(path, { zoneKey, capacityUnits });
    byBranch.set(branchId, rules);
  }
  return byBranch;
}

/**
 * One target per field, with the statuses of every draft that puts stock there: a whole unit's keys
 * arrive as drafts of one line. The place comes from the posting's lookups, which read it already.
 */
function zoneTargetsOf(
  lookups: PostingLookups,
  drafts: readonly { readonly field: string; readonly draft: MoveLineDraft }[],
): ZoneTarget[] {
  const statusesByField = new Map<string, { place: LocationRecord; statuses: string[] }>();
  for (const { field, draft } of drafts) {
    const { locationId, status } = draft.toDimensions;
    const place = lookups.location(locationId);
    if (place === undefined) {
      throw new Error(`Place ${locationId} was read for the move but is not in its lookups.`);
    }
    const target = statusesByField.get(field) ?? { place, statuses: [] };
    target.statuses.push(status);
    statusesByField.set(field, target);
  }
  return [...statusesByField].map(([field, target]) => ({ field, ...target }));
}

/**
 * Refuses a put-away or transfer into a place whose zone does not take every status being put
 * there (ADR-0034 D3). The rules of every target and its ancestors are read in one statement, before
 * any line is checked; no place row is locked and nothing is written. A place with no rule, or a
 * rule with no zone, takes anything. Without the pack's `placeZones` port no zone is known, so
 * nothing is checked and the move posts as it did before zones existed.
 */
export async function refuseZoneMismatches(
  tx: AppDatabase,
  check: {
    readonly branchId: string;
    readonly ports: Pick<InventoryPorts, 'placeZones'>;
    readonly movementTypeKey: string;
    readonly lookups: PostingLookups;
    readonly drafts: readonly { readonly field: string; readonly draft: MoveLineDraft }[];
  },
): Promise<void> {
  const zones = check.ports.placeZones?.().zones;
  if (zones === undefined || !ZONE_CHECKED_MOVEMENTS.includes(check.movementTypeKey)) {
    return;
  }
  const targets = zoneTargetsOf(check.lookups, check.drafts);
  const paths = new Set(targets.flatMap((target) => pathsToRoot(target.place.path)));
  const rules: ReadonlyMap<string, PlaceRuleSetting> = await findPlaceRulesAtPaths(
    tx,
    check.branchId,
    [...paths],
  );
  for (const { field, place, statuses } of targets) {
    const zoneKey = resolvePlaceRule(place.path, rules)?.zoneKey ?? null;
    if (zoneKey !== null && !zoneTakesStatuses(zones, zoneKey, statuses)) {
      const named = [...new Set(statuses)].join(', ');
      refuseWith(
        placeRuleErrors.zoneMismatch,
        field,
        `${named} at ${place.path} in zone ${zoneKey}`,
      );
    }
  }
}
