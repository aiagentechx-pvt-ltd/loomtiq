import 'reflect-metadata';
import { PermissionCatalogue, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { SettingsController } from './settings.controller';
import { declaredGroups, negativeStockGroup } from './groups';
import { settingsPermissions } from './permissions';

function required(method: string): string | undefined {
  const handler = (SettingsController.prototype as unknown as Record<string, unknown>)[method];
  return Reflect.getMetadata(REQUIRED_PERMISSION, handler as object) as string | undefined;
}

describe('settings routes check their own action', () => {
  it.each([
    ['groups', 'master-data.settings.view'],
    ['effective', 'master-data.settings.view'],
    ['values', 'master-data.settings.view'],
    ['set', 'master-data.settings.edit'],
    ['clear', 'master-data.settings.edit'],
  ])('%s requires %s', (method, key) => {
    expect(required(method)).toBe(key);
  });

  it('registers both keys in the permission catalogue', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register(settingsPermissions);
    expect(catalogue.has('master-data.settings.view')).toBe(true);
    expect(catalogue.has('master-data.settings.edit')).toBe(true);
  });
});

describe('declared groups', () => {
  it('POL-3: negative stock is forbidden by default, per warehouse type, at every level', () => {
    expect(declaredGroups([], [])).toContain(negativeStockGroup);
    expect(negativeStockGroup.subject?.kind).toBe('warehouse_type');
    const allowed = negativeStockGroup.attributes['allowed'];
    expect(allowed).toMatchObject({ kind: 'boolean', default: false });
    expect(allowed?.levels).toEqual([
      'tenant',
      'company',
      'division',
      'region_zone',
      'region',
      'zone',
      'branch',
    ]);
  });
});
