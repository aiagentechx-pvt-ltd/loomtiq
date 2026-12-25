import { fillByZone, type ZonedPlace } from '../domain/zone-fill';

const place = (zoneKey: string | null, used: number, capacityUnits: number | null): ZonedPlace => ({
  zoneKey,
  used,
  capacityUnits,
});

describe('the fill of places by zone', () => {
  it('#1783 TC1 counts only places with a capacity, and says how many have none', () => {
    const places = [place('bulk', 3, 4), place('bulk', 0, 4), place('bulk', 9, null)];

    expect(fillByZone(['bulk'], places)).toEqual([
      {
        zoneKey: 'bulk',
        units: 3,
        capacityUnits: 8,
        sharePercent: '37.5',
        placesWithoutCapacity: 1,
      },
    ]);
  });

  it('#1783 TC1 gives no share for a zone where no place has a capacity', () => {
    expect(fillByZone(['bulk'], [place('bulk', 2, null)])).toMatchObject([
      { units: 0, capacityUnits: null, sharePercent: null, placesWithoutCapacity: 1 },
    ]);
  });

  it('#1783 TC1 gives more than 100 percent for an overfull zone', () => {
    expect(fillByZone(['bulk'], [place('bulk', 3, 2)])).toMatchObject([{ sharePercent: '150.0' }]);
  });

  it('#1783 TC1 keeps the order of the pack, then zones it does not list, then no zone', () => {
    const places = [place(null, 1, 1), place('gone', 1, 1), place('b', 1, 1), place('a', 1, 1)];

    const keys = fillByZone(['a', 'empty', 'b'], places).map(({ zoneKey }) => zoneKey);

    expect(keys).toEqual(['a', 'b', 'gone', null]);
  });
});
