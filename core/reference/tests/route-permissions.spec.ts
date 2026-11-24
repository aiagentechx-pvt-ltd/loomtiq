import 'reflect-metadata';
import { IS_AUTHENTICATED, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { ReferenceController } from '../api/reference.controller';

function handler(method: string): object {
  return (ReferenceController.prototype as unknown as Record<string, object>)[method] as object;
}

function metadata(method: string, key: string): unknown {
  return Reflect.getMetadata(key, handler(method));
}

describe('reference routes check their own action', () => {
  it.each([
    ['globalLists', 'master-data.global-master.view'],
    ['globalValues', 'master-data.global-master.view'],
    ['loadLists', 'master-data.global-master.save'],
    ['createValue', 'master-data.global-master.save'],
    ['updateValue', 'master-data.global-master.edit'],
    ['places', 'master-data.place.view'],
    ['loadPack', 'master-data.place.save'],
    ['createPlaceRecord', 'master-data.place.save'],
    ['updatePlace', 'master-data.place.edit'],
    ['units', 'master-data.unit-of-measure.view'],
    ['loadUnits', 'master-data.unit-of-measure.save'],
    ['createUnit', 'master-data.unit-of-measure.save'],
    ['updateUnit', 'master-data.unit-of-measure.edit'],
    ['conversions', 'master-data.unit-of-measure.view'],
    ['createConversionRecord', 'master-data.unit-of-measure.save'],
    ['updateConversion', 'master-data.unit-of-measure.edit'],
  ])('%s requires %s', (method, key) => {
    expect(metadata(method, REQUIRED_PERMISSION)).toBe(key);
  });

  it.each([
    'lookupGlobal',
    'lookupLevels',
    'lookupPlaceCascade',
    'lookupPath',
    'lookupUnitList',
    'lookupConversionList',
  ])('lookup %s needs a sign-in and no key', (method) => {
    expect(metadata(method, IS_AUTHENTICATED)).toBe(true);
    expect(metadata(method, REQUIRED_PERMISSION)).toBeUndefined();
  });

  it('no handler deletes anything', () => {
    const names = Object.getOwnPropertyNames(ReferenceController.prototype).filter(
      (name) => name !== 'constructor',
    );
    // Nest stores the HTTP verb as a number on the handler. DELETE is 3.
    const verbs = names.map((name) => Reflect.getMetadata('method', handler(name)) as unknown);
    expect(verbs.length).toBeGreaterThan(20);
    expect(verbs).not.toContain(3);
  });
});
