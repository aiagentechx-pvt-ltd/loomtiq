import {
  placeZonesPackSchema,
  resolvePlaceRule,
  suggestPlaces,
  zoneTakesStatuses,
  type PlaceRuleSetting,
  type PlaceZone,
  type SuggestionPlace,
} from '../domain';

const generalZone: PlaceZone = {
  key: 'general',
  messageKey: 'pack.zone.general',
  statuses: ['available'],
};
const holdZone: PlaceZone = {
  key: 'held',
  messageKey: 'pack.zone.held',
  statuses: ['quality_hold', 'blocked', 'damaged'],
};
const zones = [generalZone, holdZone];

function rulesAt(entries: Record<string, PlaceRuleSetting>): Map<string, PlaceRuleSetting> {
  return new Map(Object.entries(entries));
}

function placeAt(id: string, overrides: Partial<SuggestionPlace> = {}): SuggestionPlace {
  return {
    id,
    code: id,
    path: `Store/${id}`,
    zoneKey: 'general',
    capacityUnits: null,
    used: 0,
    ...overrides,
  };
}

describe('place zones and the put-away suggestion', () => {
  it('RCK-02 TC1 resolves the nearest ancestor rule for a place', () => {
    const rules = rulesAt({
      'Fabric store/F': { zoneKey: 'general', capacityUnits: null },
      'Fabric store/F/B07': { zoneKey: 'quarantine', capacityUnits: null },
    });

    expect(resolvePlaceRule('Fabric store/F/B07/03', rules)?.zoneKey).toBe('quarantine');
    expect(resolvePlaceRule('Fabric store/F/B08/01', rules)?.zoneKey).toBe('general');
    expect(resolvePlaceRule('Fabric store/F/B07', rules)?.zoneKey).toBe('quarantine');
  });

  it('RCK-02 TC2 leaves a place with no rule anywhere unrestricted', () => {
    const rules = rulesAt({ 'Fabric store/F': { zoneKey: 'general', capacityUnits: 2 } });

    expect(resolvePlaceRule('Fabric store/G/B01', rules)).toBeNull();
    expect(resolvePlaceRule('Fabric store/FX/B01', rules)).toBeNull();
    expect(resolvePlaceRule('Fabric store/F/B01', new Map())).toBeNull();
  });

  it('RCK-02 TC3 refuses a zone that does not take every status in the unit tree', () => {
    expect(zoneTakesStatuses(zones, 'general', ['available', 'quality_hold'])).toBe(false);
    expect(zoneTakesStatuses(zones, 'general', ['available'])).toBe(true);
    expect(zoneTakesStatuses(zones, 'held', ['quality_hold', 'damaged'])).toBe(true);
    expect(zoneTakesStatuses(zones, 'not_in_pack', ['available'])).toBe(false);
  });

  it('RCK-02 TC4 shares the use of earlier units so no place is over-filled', () => {
    const places = [placeAt('B', { capacityUnits: 2 }), placeAt('A', { capacityUnits: 1 })];
    const units = ['u1', 'u2', 'u3'].map((handlingUnitId) => ({
      handlingUnitId,
      statuses: ['available'],
    }));

    const suggestions = suggestPlaces(units, places, zones);

    expect(suggestions.map((suggestion) => suggestion.place?.id)).toEqual(['A', 'B', 'B']);
    expect(suggestions.every((suggestion) => suggestion.noPlace === null)).toBe(true);
  });

  it('RCK-02 TC4 counts the units already in a place against its room', () => {
    const places = [placeAt('A', { capacityUnits: 2, used: 1 }), placeAt('B')];
    const units = ['u1', 'u2'].map((handlingUnitId) => ({
      handlingUnitId,
      statuses: ['available'],
    }));

    const suggestions = suggestPlaces(units, places, zones);

    expect(suggestions.map((suggestion) => suggestion.place?.id)).toEqual(['A', 'B']);
  });

  it('RCK-02 TC5 says every place is full when zones take the status but no room is left', () => {
    const places = [placeAt('A', { capacityUnits: 1, used: 1 })];

    const [suggestion] = suggestPlaces(
      [{ handlingUnitId: 'u1', statuses: ['available'] }],
      places,
      zones,
    );

    expect(suggestion).toEqual({ handlingUnitId: 'u1', place: null, noPlace: 'every_place_full' });
  });

  it('RCK-02 TC6 says no zone takes the status when no place may hold it', () => {
    const places = [placeAt('A'), placeAt('B', { zoneKey: 'not_in_pack' })];

    const [suggestion] = suggestPlaces(
      [{ handlingUnitId: 'u1', statuses: ['quality_hold'] }],
      places,
      zones,
    );

    expect(suggestion?.noPlace).toBe('no_zone_takes_status');
    expect(suggestion?.place).toBeNull();
  });

  it('RCK-02 says nothing is free when there is no candidate place', () => {
    const [suggestion] = suggestPlaces(
      [{ handlingUnitId: 'u1', statuses: ['available'] }],
      [],
      zones,
    );

    expect(suggestion?.noPlace).toBe('nothing_free');
  });

  it('RCK-02 suggests an unrestricted place for any status and names why', () => {
    const places = [placeAt('A', { zoneKey: null }), placeAt('B', { capacityUnits: 3 })];

    const [held] = suggestPlaces([{ handlingUnitId: 'u1', statuses: ['blocked'] }], places, zones);
    const [loose] = suggestPlaces(
      [{ handlingUnitId: 'u2', statuses: ['available'] }],
      places.slice(1),
      zones,
    );

    expect(held?.place?.id).toBe('A');
    expect(held?.place?.reasonKeys).toEqual(['no_limit']);
    expect(loose?.place?.reasonKeys).toEqual(['zone_matches_status', 'has_room']);
  });
});

describe('place zones pack topic', () => {
  it('RCK-02 TC7 fails naming a status that does not exist', () => {
    const result = placeZonesPackSchema.safeParse({
      zones: [{ key: 'general', messageKey: 'pack.zone.general', statuses: ['available', 'lost'] }],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('"lost"');
  });

  it('RCK-02 TC7 fails naming a zone listed twice', () => {
    const result = placeZonesPackSchema.safeParse({
      zones: [generalZone, generalZone],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('"general"');
  });

  it.each([0, 101, 80.5])('#1771 fails when %s percent is given as nearly full', (percent) => {
    const result = placeZonesPackSchema.safeParse({ zones, nearlyFullPercent: percent });

    expect(result.error?.issues[0]?.path).toEqual(['nearlyFullPercent']);
  });

  it('RCK-02 TC7 accepts a valid topic', () => {
    expect(placeZonesPackSchema.safeParse({ zones }).success).toBe(true);
  });
});
