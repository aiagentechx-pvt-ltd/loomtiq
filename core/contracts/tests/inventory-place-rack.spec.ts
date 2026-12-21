import * as contractsIndex from '../src/index';
import { placeOccupancies, placeRackSchema } from '../src/inventory-place-rack';
import { inventoryReadPaths } from '../src/inventory-read';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';

const rack = {
  id,
  code: 'RACK-A',
  name: 'Rack A',
  path: 'Main / Store / RACK-A',
  parentName: 'Store',
};

const place = {
  id: secondId,
  code: 'A-01',
  name: 'Bay A-01',
  occupancy: 'empty' as const,
  lockedForCount: false,
};

describe('place rack contract', () => {
  it('#773 TC1 accepts the occupancy values empty and in_use and refuses others', () => {
    expect(placeOccupancies).toEqual(['empty', 'in_use']);
    const inUse = { ...place, occupancy: 'in_use' as const };
    expect(placeRackSchema.parse({ rack, places: [place, inUse] }).places).toHaveLength(2);
    expect(
      placeRackSchema.safeParse({ rack, places: [{ ...place, occupancy: 'full' }] }).success,
    ).toBe(false);
  });

  it('#773 TC2 requires lockedForCount on every place', () => {
    const withoutLock = { id: place.id, code: place.code, name: place.name, occupancy: 'empty' };
    expect(placeRackSchema.safeParse({ rack, places: [withoutLock] }).success).toBe(false);
    expect(
      placeRackSchema.safeParse({ rack, places: [{ ...place, lockedForCount: 1 }] }).success,
    ).toBe(false);
    expect(
      placeRackSchema.parse({ rack, places: [{ ...place, lockedForCount: true }] }).places[0]
        ?.lockedForCount,
    ).toBe(true);
  });

  it('#773 TC3 accepts a null rack and a null parent name', () => {
    expect(placeRackSchema.parse({ rack: null, places: [] }).rack).toBeNull();
    expect(
      placeRackSchema.parse({ rack: { ...rack, parentName: null }, places: [] }).rack?.parentName,
    ).toBeNull();
    expect(placeRackSchema.safeParse({ places: [] }).success).toBe(false);
  });

  it('#773 TC4 serves the rack at its path and exports it from the index', () => {
    expect(inventoryReadPaths.placeRack).toBe('/v1/inventory/locations/{locationId}/rack');
    expect(contractsIndex.placeRackSchema).toBe(placeRackSchema);
  });
});
