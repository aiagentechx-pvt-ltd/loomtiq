import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { catalogueModules, isModuleMapped } from '@loomtiq/access';
import { permissions as inventoryPermissions } from '@loomtiq/inventory';
import { permissions as purchasingPermissions } from '@loomtiq/purchasing';
import { permissions as qualityPermissions } from '@loomtiq/quality';
import { registeredPermissions } from './permissions';

describe('the plan map covers every module the api registers', () => {
  it('names each module on purpose, so a new module cannot slip into the wrong edition', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register(registeredPermissions);
    const unmapped = [...catalogueModules(catalogue).keys()].filter(
      (module) => !isModuleMapped(module),
    );
    // Add the module to CORE_MODULES or OPERATIONS_MODULES in access/application/module-plan.ts.
    expect(unmapped).toEqual([]);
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
});
