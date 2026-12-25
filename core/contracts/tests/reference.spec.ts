import { UNITS, type UnitDimension } from '@loomtiq/quantity';
import {
  conversionFactor,
  createGlobalValueSchema,
  createPlaceSchema,
  createUnitConversionSchema,
  createUnitOfMeasureSchema,
  globalValueListQuerySchema,
  placeLookupQuerySchema,
  unitDimensions,
  unitListQuerySchema,
  unitLookupQuerySchema,
  unitOptionSchema,
  updateUnitConversionSchema,
} from '../src/reference';

const id = '018f4d1a-7c3a-7000-8000-000000000001';

describe('reference contracts', () => {
  it('a conversion factor is an exact positive decimal string', () => {
    for (const good of ['50', '0.5', '12.123456', '99999999999999.5', '0.000001']) {
      expect(conversionFactor.safeParse(good).success, good).toBe(true);
    }
    for (const bad of ['0', '0.0', '-1', '1e3', '12.1234567', ' 5', 'abc', '', '123456789012345']) {
      expect(conversionFactor.safeParse(bad).success, bad).toBe(false);
    }
    expect(conversionFactor.safeParse(50).success).toBe(false);
  });

  it('a unit code has at most 5 characters', () => {
    const base = { name: 'Percent', standardCode: 'P1' };
    expect(createUnitOfMeasureSchema.safeParse({ ...base, code: '%' }).success).toBe(true);
    expect(createUnitOfMeasureSchema.safeParse({ ...base, code: 'ABCDE' }).success).toBe(true);
    expect(createUnitOfMeasureSchema.safeParse({ ...base, code: 'ABCDEF' }).success).toBe(false);
    expect(createUnitOfMeasureSchema.safeParse({ ...base, code: 'A B' }).success).toBe(false);
    expect(createUnitOfMeasureSchema.safeParse({ ...base, code: '' }).success).toBe(false);
  });

  it('pages every list with the same sizes and defaults', () => {
    expect(globalValueListQuerySchema.parse({})).toEqual({
      status: 'all',
      search: '',
      page: 1,
      pageSize: 25,
    });
    expect(globalValueListQuerySchema.parse({ page: '3', pageSize: '100' })).toMatchObject({
      page: 3,
      pageSize: 100,
    });
    expect(globalValueListQuerySchema.safeParse({ pageSize: '30' }).success).toBe(false);
    expect(globalValueListQuerySchema.safeParse({ pageSize: '5000' }).success).toBe(false);
    expect(placeLookupQuerySchema.safeParse({ parentId: 'not-a-uuid' }).success).toBe(false);
    expect(unitLookupQuerySchema.safeParse({ dimension: 'colour' }).success).toBe(false);
  });

  it('a global master value has a code, a name and at most one upper-case group letter', () => {
    expect(
      createGlobalValueSchema.parse({ code: 'EG', name: 'Cool room', groupCode: 'C' }),
    ).toMatchObject({ remarks: null, groupCode: 'C' });
    expect(
      createGlobalValueSchema.safeParse({ code: 'EG', name: 'x', groupCode: 'cc' }).success,
    ).toBe(false);
    expect(createGlobalValueSchema.safeParse({ code: 'E G', name: 'x' }).success).toBe(false);
    expect(createGlobalValueSchema.safeParse({ code: 'EG', name: '   ' }).success).toBe(false);
    expect(
      createGlobalValueSchema.safeParse({ code: 'EG', name: 'x', sequence: 10000 }).success,
    ).toBe(false);
  });

  it('a place needs a parent and a conversion needs an item and two units', () => {
    expect(
      createPlaceSchema.safeParse({ level: 'district', code: 'RIV', name: 'Riverside' }).success,
    ).toBe(false);
    expect(
      createPlaceSchema.safeParse({ parentId: id, level: 'district', code: 'RIV', name: 'Riverside' })
        .success,
    ).toBe(true);
    expect(
      createUnitConversionSchema.safeParse({
        itemId: id,
        fromUnitId: id,
        toUnitId: id,
        factor: '2',
      }).success,
    ).toBe(true);
    expect(
      createUnitConversionSchema.safeParse({ fromUnitId: id, toUnitId: id, factor: '2' }).success,
    ).toBe(false);
    expect(updateUnitConversionSchema.safeParse({ factor: '2', active: true }).success).toBe(false);
  });

  it('#103 TC1 unit list and lookup queries accept weight per area and energy', () => {
    for (const dimension of ['mass_per_area', 'energy']) {
      expect(unitListQuerySchema.safeParse({ dimension }).success, dimension).toBe(true);
      expect(unitLookupQuerySchema.safeParse({ dimension }).success, dimension).toBe(true);
    }
    expect(unitListQuerySchema.safeParse({ dimension: 'colour' }).success).toBe(false);
    expect(unitLookupQuerySchema.safeParse({ dimension: 'colour' }).success).toBe(false);
  });

  it('#103 TC2 a unit option accepts a kilowatt hour row in the energy dimension', () => {
    const kilowattHour = {
      id,
      code: 'KWH',
      name: 'Kilowatt hour',
      standardCode: 'KWH',
      dimension: 'energy',
      decimals: 3,
    };
    expect(unitOptionSchema.safeParse(kilowattHour).success).toBe(true);
  });

  it('#103 TC3 #143 TC6 the contract and the unit table have the same dimensions', () => {
    const tableDimensions = new Set(Object.values(UNITS).map((unit) => unit.dimension));
    expect([...tableDimensions].sort()).toEqual([...unitDimensions].sort());
    expectTypeOf<(typeof unitDimensions)[number]>().toEqualTypeOf<UnitDimension>();
  });
});
