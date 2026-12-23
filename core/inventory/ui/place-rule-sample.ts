import type { PlaceRuleView, PlaceWithoutZone } from '@loomtiq/contracts';
import type { PlaceReads } from './place-rule-draft';

const placeIdPrefix = '0199b2a0-7c31-7abc-8def-05';
const sampleBranchPath = 'STO';

function placeId(index: number): string {
  return `${placeIdPrefix}${String(index).padStart(10, '0')}`;
}

/** Neutral zone words for the sample and the stories; the host passes the pack's own. */
export const placeRuleSampleZones = [
  { value: 'zone_a', label: 'Zone A' },
  { value: 'zone_b', label: 'Zone B' },
] as const;

/** Places with a rule: one with room, one over capacity, one with no zone and no limit. */
export const placeRuleSampleRows: readonly PlaceRuleView[] = [
  {
    locationId: placeId(1),
    code: 'STO-A1',
    name: 'Bin A1',
    path: `${sampleBranchPath}/A1`,
    zoneKey: 'zone_a',
    capacityUnits: 10,
    version: 1,
  },
  {
    locationId: placeId(2),
    code: 'STO-A2',
    name: 'Bin A2',
    path: `${sampleBranchPath}/A2`,
    zoneKey: 'zone_b',
    capacityUnits: 4,
    version: 2,
  },
  {
    locationId: placeId(3),
    code: 'STO-A3',
    name: 'Bin A3',
    path: `${sampleBranchPath}/A3`,
    zoneKey: null,
    capacityUnits: null,
    version: 1,
  },
];

/** A place no rule covers, neither its own nor one from a place above. */
export const placeRuleSamplePlaceWithoutZone: PlaceWithoutZone = {
  locationId: placeId(5),
  code: 'STO-B1',
  name: 'Bin B1',
  path: `${sampleBranchPath}/B1`,
  zoneKey: null,
  capacityUnits: null,
  version: null,
};

/** Places with no rule of their own: a bin under STO-A1, and one with no rule above it. */
export const placeRuleSamplePlacesWithoutRule: readonly Pick<
  PlaceRuleView,
  'locationId' | 'code' | 'name' | 'path'
>[] = [
  {
    locationId: placeId(4),
    code: 'STO-A1-01',
    name: 'Bin A1, level 1',
    path: `${sampleBranchPath}/A1/01`,
  },
  placeRuleSamplePlaceWithoutZone,
];

/** Units in each sample place, as the rack read gives them. */
export const placeRuleSampleUse: ReadonlyMap<string, number> = new Map([
  [placeId(1), 6],
  [placeId(2), 7],
  [placeId(3), 2],
]);

const [ruleOfA1] = placeRuleSampleRows;
const [binUnderA1] = placeRuleSamplePlacesWithoutRule;

/** Finds every sample place by its path. The bin under STO-A1 takes its rule, as the server resolves it. */
export const placeRuleSampleReads: PlaceReads = {
  findPlaces: () =>
    Promise.resolve({
      rows: [...placeRuleSampleRows, ...placeRuleSamplePlacesWithoutRule].map((place) => ({
        value: place.locationId,
        label: place.path,
      })),
      nextPageToken: null,
    }),
  readRack: (locationId) =>
    Promise.resolve(
      ruleOfA1 !== undefined && binUnderA1?.locationId === locationId
        ? {
            rack: {
              id: ruleOfA1.locationId,
              code: ruleOfA1.code,
              name: ruleOfA1.name,
              path: ruleOfA1.path,
              parentName: null,
            },
            places: [
              {
                id: locationId,
                code: binUnderA1.code,
                name: binUnderA1.name,
                occupancy: 'empty',
                lockedForCount: false,
                zoneKey: ruleOfA1.zoneKey,
                capacityUnits: ruleOfA1.capacityUnits,
              },
            ],
          }
        : { rack: null, places: [] },
    ),
};
