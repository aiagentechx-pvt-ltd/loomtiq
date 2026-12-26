import * as contractsIndex from '../src/index';
import { placeRackSchema } from '../src/inventory-place-rack';
import {
  nearlyFullPercentSchema,
  nearlyFullPlacesSchema,
  placeRuleErrors,
  placeRuleLimits,
  placeRuleListSchema,
  putAwaySuggestionQuerySchema,
  putAwaySuggestionSchema,
  savePlaceRuleCommandSchema,
} from '../src/inventory-place-rules';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';

const command = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000020',
  locationId: id,
  expectedVersion: null,
  zoneKey: 'general',
  capacityUnits: 4,
};

const manyIds = (length: number) =>
  Array.from(
    { length },
    (_, index) => `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
  );

describe('place rules contract', () => {
  it('#925 TC1 refuses a capacity of 0 or 10000 and takes 1, 9999 and none', () => {
    const withCapacity = (capacityUnits: number | null) =>
      savePlaceRuleCommandSchema.safeParse({ ...command, capacityUnits }).success;
    expect(withCapacity(0)).toBe(false);
    expect(withCapacity(placeRuleLimits.capacityUnitsMax + 1)).toBe(false);
    expect(withCapacity(1)).toBe(true);
    expect(withCapacity(placeRuleLimits.capacityUnitsMax)).toBe(true);
    expect(withCapacity(null)).toBe(true);
    expect(savePlaceRuleCommandSchema.safeParse({ ...command, commandId: undefined }).success).toBe(
      false,
    );
  });

  it('#925 TC2 refuses 0 or 51 handling units in the suggestion query and reads a list from a query string', () => {
    const withUnits = (handlingUnitIds: string[]) =>
      putAwaySuggestionQuerySchema.safeParse({ handlingUnitIds }).success;
    expect(withUnits([])).toBe(false);
    expect(withUnits(manyIds(placeRuleLimits.suggestionUnitsMax + 1))).toBe(false);
    expect(withUnits(manyIds(placeRuleLimits.suggestionUnitsMax))).toBe(true);
    const fromQueryString = putAwaySuggestionQuerySchema.parse({
      handlingUnitIds: `${id},${secondId}`,
      without: secondId,
    });
    expect(fromQueryString.handlingUnitIds).toEqual([id, secondId]);
    expect(fromQueryString.without).toEqual([secondId]);
    expect(putAwaySuggestionQuerySchema.parse({ handlingUnitIds: [id] }).without).toEqual([]);
    expect(
      putAwaySuggestionQuerySchema.safeParse({
        handlingUnitIds: [id],
        without: manyIds(placeRuleLimits.withoutMax + 1),
      }).success,
    ).toBe(false);
  });

  it('#925 TC3 reads an old rack that has none of the new fields', () => {
    const oldPlace = {
      id,
      code: 'A-01',
      name: 'Bay A-01',
      occupancy: 'empty' as const,
      lockedForCount: false,
    };
    const parsed = placeRackSchema.parse({ rack: null, places: [oldPlace] });
    expect(parsed.places[0]).toEqual(oldPlace);
    const newPlace = { ...oldPlace, zoneKey: 'hold', capacityUnits: 6, used: 7 };
    expect(placeRackSchema.parse({ rack: null, places: [newPlace] }).places[0]).toMatchObject({
      zoneKey: 'hold',
      capacityUnits: 6,
      used: 7,
    });
    expect(
      placeRackSchema.safeParse({ rack: null, places: [{ ...newPlace, used: -1 }] }).success,
    ).toBe(false);
  });

  it('#925 TC4 gives every error code a message and exports the contract from the index', () => {
    const errors = Object.values(placeRuleErrors);
    expect(errors.map((error) => error.code)).toEqual([
      'place_zone_mismatch',
      'place_zone_unknown',
      'place_rule_not_for_place',
    ]);
    for (const error of errors) {
      expect(error.message.length).toBeGreaterThan(0);
    }
    expect(contractsIndex.placeRuleErrors).toBe(placeRuleErrors);
    expect(contractsIndex.savePlaceRuleCommandSchema).toBe(savePlaceRuleCommandSchema);
    expect(contractsIndex.putAwaySuggestionSchema).toBe(putAwaySuggestionSchema);
  });

  it('#925 TC4 a suggestion names a place with its reasons, or says why there is none', () => {
    const place = {
      id,
      code: 'A-01',
      path: 'Main / Store / A-01',
      zoneKey: 'general',
      used: 1,
      capacityUnits: null,
      reasonKeys: ['zone_matches_status', 'no_limit'],
    };
    expect(
      putAwaySuggestionSchema.safeParse({ handlingUnitId: secondId, place, noPlace: null }).success,
    ).toBe(true);
    expect(
      putAwaySuggestionSchema.safeParse({
        handlingUnitId: secondId,
        place: null,
        noPlace: 'every_place_full',
      }).success,
    ).toBe(true);
    expect(
      putAwaySuggestionSchema.safeParse({
        handlingUnitId: secondId,
        place: null,
        noPlace: 'too_far',
      }).success,
    ).toBe(false);
  });

  it('#931 TC2 a rule row names its place, zone, capacity and version, and a cleared setting is null', () => {
    const row = {
      locationId: id,
      code: 'A-01',
      name: 'Bin A-01',
      path: 'Main/A-01',
      zoneKey: 'general',
      capacityUnits: 4,
      version: 2,
    };
    const parsed = placeRuleListSchema.parse({
      rows: [row, { ...row, locationId: secondId, zoneKey: null, capacityUnits: null }],
    });
    expect(parsed.rows.map((rule) => [rule.zoneKey, rule.capacityUnits])).toEqual([
      ['general', 4],
      [null, null],
    ]);
    expect(placeRuleListSchema.safeParse({ rows: [{ ...row, version: 0 }] }).success).toBe(false);
  });

  describe('nearly full places', () => {
    const nearlyFull = {
      id,
      code: 'A-01',
      path: 'Main / Store / A-01',
      used: 9,
      capacityUnits: 10,
    };
    const answer = { nearlyFullPercent: 85, placeCount: 1, places: [nearlyFull] };
    const isAnswer = (changes: object) =>
      nearlyFullPlacesSchema.safeParse({ ...answer, ...changes }).success;

    it('#1770 TC1 describes a nearly full place', () => {
      expect(nearlyFullPlacesSchema.parse(answer)).toEqual(answer);
    });

    it('#1770 TC1 refuses a place without a capacity', () => {
      expect(isAnswer({ places: [{ ...nearlyFull, capacityUnits: null }] })).toBe(false);
    });

    it('#1770 TC2 says when no limit is set', () => {
      const noLimit = { nearlyFullPercent: null, placeCount: 0, places: [] };
      expect(nearlyFullPlacesSchema.parse(noLimit)).toEqual(noLimit);
      expect(isAnswer({ nearlyFullPercent: undefined })).toBe(false);
    });

    it('#1770 lists at most the ten fullest places and counts them all', () => {
      const listOf = (length: number) => Array.from({ length }, () => nearlyFull);
      expect(isAnswer({ placeCount: 11, places: listOf(10) })).toBe(true);
      expect(isAnswer({ placeCount: 11, places: listOf(11) })).toBe(false);
    });

    it('#1770 takes 1 to 100 percent', () => {
      const isPercent = (percent: number) => nearlyFullPercentSchema.safeParse(percent).success;
      expect([0, 1, 100, 101].map(isPercent)).toEqual([false, true, true, false]);
    });
  });
});
