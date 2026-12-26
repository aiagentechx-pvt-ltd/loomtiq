import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { catalogueModules, featureForModule, isModuleMapped } from '@loomtiq/access';
import { permissions as inventoryPermissions } from '@loomtiq/inventory';
import { permissions as labellingPermissions } from '@loomtiq/labelling';
import { permissions as productionPermissions } from '@loomtiq/production';
import { permissions as purchasingPermissions } from '@loomtiq/purchasing';
import { permissions as qualityPermissions } from '@loomtiq/quality';
import { permissions as shippingPermissions } from '@loomtiq/shipping';
import { registeredPermissions } from './permissions';

describe('the plan map covers every module the api registers', () => {
  it('names each module on purpose, so a new module cannot slip into the wrong edition', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register(registeredPermissions);
    const unmapped = [...catalogueModules(catalogue).keys()].filter(
      (module) => !isModuleMapped(module),
    );
    // Add the module to CORE_MODULES, OPERATIONS_MODULES or PRODUCTION_MODULES in access/application/module-plan.ts.
    expect(unmapped).toEqual([]);
  });

  it('#1056 TC1 registers permissions for exactly the known modules, none of them finance', () => {
    const modules = new Set(registeredPermissions.map((permission) => permission.module));
    expect([...modules].sort()).toEqual([
      'access',
      'audit',
      'gate',
      'integration',
      'inventory',
      'labelling',
      'master-data',
      'production',
      'purchasing',
      'quality',
      'shipping',
      'support',
      'workforce',
    ]);
  });

  it('HOST-1 TC2 registers every inventory, purchasing and quality permission key', () => {
    const keys = new Set(registeredPermissions.map(permissionKey));
    for (const permission of [
      ...inventoryPermissions,
      ...purchasingPermissions,
      ...qualityPermissions,
    ]) {
      expect(keys.has(permissionKey(permission))).toBe(true);
    }
  });

  it('FGD-T14 TC4 registers every shipping permission key, in the operations plan', () => {
    const keys = new Set(registeredPermissions.map(permissionKey));
    expect(
      shippingPermissions.filter((permission) => !keys.has(permissionKey(permission))),
    ).toEqual([]);
    expect(isModuleMapped('shipping')).toBe(true);
  });

  it('#920 registers every labelling permission key, in the operations plan', () => {
    const keys = new Set(registeredPermissions.map(permissionKey));
    expect(
      labellingPermissions.filter((permission) => !keys.has(permissionKey(permission))),
    ).toEqual([]);
    expect(isModuleMapped('labelling')).toBe(true);
  });

  it('#1516 TC1 registers every production permission key', () => {
    const keys = new Set(registeredPermissions.map(permissionKey));
    expect(
      productionPermissions.filter((permission) => !keys.has(permissionKey(permission))),
    ).toEqual([]);
  });

  it('#1516 TC2 names production on purpose, in a plan feature of its own', () => {
    expect(isModuleMapped('production')).toBe(true);
    expect(featureForModule('production')).toBe('production');
  });
});
