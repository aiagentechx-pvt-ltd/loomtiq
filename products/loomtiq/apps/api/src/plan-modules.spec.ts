import { catalogueModules, isModuleMapped } from '@loomtiq/access';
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
});
