import type { PlaceRuleView } from '@loomtiq/contracts';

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

/** Units in each sample place, as the rack read gives them. */
export const placeRuleSampleUse: ReadonlyMap<string, number> = new Map([
  [placeId(1), 6],
  [placeId(2), 7],
  [placeId(3), 2],
]);
