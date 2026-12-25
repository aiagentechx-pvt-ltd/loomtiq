import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { permissions as masterDataPermissions } from '@loomtiq/master-data';
import { permissions as productionPermissions } from '@loomtiq/production';
import { permissions as workforcePermissions } from '@loomtiq/workforce';
import { permissions } from '../domain/permissions';
import {
  CORE_FEATURE,
  OPERATIONS_FEATURE,
  PRODUCTION_FEATURE,
  ModuleNotInPlanError,
  catalogueModules,
  featureForModule,
  isModuleExempt,
  isModuleMapped,
  moduleAllowed,
  moduleOfKey,
} from '../application/module-plan';
import { toMenu, type AccessPrincipal } from '../application/principal';

/** A person who holds every key in `grantedKeys`, in a tenant whose plan has `features`. */
const principalWith = (features: string[], grantedKeys: Set<string>): AccessPrincipal => ({
  tenantId: 't',
  userId: 'u',
  loginId: 'EMP-1',
  displayName: 'Ada',
  auth: null,
  scope: null,
  permissions: grantedKeys,
  branches: [],
  activeBranchId: null,
  accessExpiresAt: null,
  features: new Set(features),
  party: null,
});

describe('which plan feature covers each module', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register([...permissions, ...masterDataPermissions, ...workforcePermissions]);

  it('maps every registered module on purpose, as core', () => {
    // A new module must be added to the map deliberately: this fails until someone decides.
    expect([...catalogueModules(catalogue).entries()].sort()).toEqual([
      ['access', CORE_FEATURE],
      ['audit', CORE_FEATURE],
      ['master-data', CORE_FEATURE],
      ['workforce', CORE_FEATURE],
    ]);
  });

  it('puts a module nobody mapped behind the operations edition', () => {
    expect(featureForModule('food-plant')).toBe(OPERATIONS_FEATURE);
    expect(featureForModule('workforce')).toBe(CORE_FEATURE);
    expect(featureForModule('support')).toBe(CORE_FEATURE);
  });

  it('reads the module from a permission key', () => {
    expect(moduleOfKey('master-data.branch.view')).toBe('master-data');
  });

  it('never hides administration, so a plan problem can be fixed', () => {
    expect(isModuleExempt('access')).toBe(true);
    expect(moduleAllowed('access', new Set())).toBe(true);
    expect(moduleAllowed('workforce', new Set())).toBe(false);
    expect(moduleAllowed('workforce', new Set([CORE_FEATURE]))).toBe(true);
    expect(moduleAllowed('food-plant', new Set([CORE_FEATURE]))).toBe(false);
  });

  it('answers 403 ENT-003 for a module outside the plan', () => {
    const error = new ModuleNotInPlanError('workforce', CORE_FEATURE);
    expect(error.status).toBe(403);
    expect(error.toBody()).toEqual({
      code: 'ENT-003',
      message: 'This module is not included in your plan.',
      kind: 'module',
      module: 'workforce',
      feature: 'core',
    });
  });

  it('leaves a module outside the plan out of the menu', () => {
    const granted = new Set(catalogue.grantable().map(permissionKey));
    const modulesOf = (features: string[]) =>
      new Set(toMenu(principalWith(features, granted), catalogue).menus.map((item) => item.module));
    expect(modulesOf([CORE_FEATURE])).toEqual(
      new Set(['access', 'audit', 'workforce', 'master-data']),
    );
    expect(modulesOf([OPERATIONS_FEATURE])).toEqual(new Set(['access']));
  });
});

describe('the plan feature of production', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(productionPermissions);
  const productionKeys = catalogue.grantable().map(permissionKey);
  const shownKeys = (features: string[]) =>
    toMenu(principalWith(features, new Set(productionKeys)), catalogue)
      .menus.flatMap((menu) => menu.actions.map((action) => `production.${menu.menu}.${action}`))
      .sort();

  it('#1485 TC1 maps production to a feature of its own', () => {
    expect(featureForModule('production')).toBe(PRODUCTION_FEATURE);
    expect(PRODUCTION_FEATURE).not.toBe(OPERATIONS_FEATURE);
  });

  it('#1485 TC5 names production in the map, not by the fallback', () => {
    expect(isModuleMapped('production')).toBe(true);
  });

  it('#1485 TC2 hides every production key without the feature', () => {
    expect(shownKeys([CORE_FEATURE, OPERATIONS_FEATURE])).toEqual([]);
  });

  it('#1485 TC3 shows every production key with the feature', () => {
    expect(shownKeys([PRODUCTION_FEATURE])).toEqual([...productionKeys].sort());
  });
});
