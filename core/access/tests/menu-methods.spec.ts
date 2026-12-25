import 'reflect-metadata';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { Pool } from 'pg';
import { AccessModule, type AccessModuleOptions } from '../api/access.module';
import type { AccessPrincipal } from '../application/principal';
import { ACCESS_DEPS, AccessService, type AccessDeps } from '../application/session';
import { permissions } from '../domain/permissions';

const portalKey = 'purchasing.supplier-portal.view';
const supplier = { id: 'p1', code: 'SUP-0001', name: 'Supplier One' };
const catalogue = new PermissionCatalogue();
catalogue.register([
  ...permissions,
  { module: 'purchasing', menu: 'supplier-portal', action: 'view', label: 'View' },
]);

function principal(party: AccessPrincipal['party'] = null): AccessPrincipal {
  return {
    tenantId: 't',
    userId: 'u',
    loginId: 'E-0001',
    displayName: 'Asha',
    auth: null,
    scope: null,
    permissions: new Set(catalogue.grantable().map(permissionKey)),
    branches: [],
    activeBranchId: null,
    accessExpiresAt: null,
    features: new Set(['core', 'food-ops']),
    party,
  };
}

/** The service as the registered module builds it, so the option's whole way to the menu is tested. */
function serviceWith(methods: Pick<AccessModuleOptions, 'scoringMethodsInUse'>): AccessService {
  const module = AccessModule.register({
    runtime: { databaseUrl: 'postgresql://unused@localhost/unused' },
    catalogue,
    db: {} as AppDatabase,
    pool: {} as Pool,
    verifier: {},
    oidc: {},
    identity: {},
    supplierPortal: { routeKeys: [portalKey], roleKeys: [portalKey] },
    ...methods,
  } as unknown as AccessModuleOptions);
  const provider = module.providers?.find(
    (candidate): candidate is { provide: symbol; useValue: AccessDeps } =>
      'provide' in candidate && candidate.provide === ACCESS_DEPS,
  );
  if (!provider) {
    throw new Error('The access module registers no ACCESS_DEPS.');
  }
  return new AccessService(provider.useValue);
}

describe('the scoring methods in use on the menu read', () => {
  it('#1440 TC1 lists the methods the host names, sorted and without repeats', () => {
    const one = serviceWith({ scoringMethodsInUse: () => ['method_a'] });
    const several = serviceWith({
      scoringMethodsInUse: () => ['method_b', 'method_a', 'method_b'],
    });
    expect(one.menu(principal()).scoringMethodsInUse).toEqual(['method_a']);
    expect(several.menu(principal()).scoringMethodsInUse).toEqual(['method_a', 'method_b']);
  });

  it('#1440 TC1 asks the host again on every menu read', () => {
    let methods = ['method_a'];
    const service = serviceWith({ scoringMethodsInUse: () => methods });
    service.menu(principal());
    methods = ['method_b'];
    expect(service.menu(principal()).scoringMethodsInUse).toEqual(['method_b']);
  });

  it('#1440 TC2 leaves the field out when the host names no methods', () => {
    const { scoringMethodsInUse: _methods, ...withoutMethods } = serviceWith({
      scoringMethodsInUse: () => ['method_a'],
    }).menu(principal());
    expect(serviceWith({}).menu(principal())).toStrictEqual(withoutMethods);
  });

  it('#1440 TC3 gives a supplier user the same methods, and still only portal menus', () => {
    const service = serviceWith({ scoringMethodsInUse: () => ['method_a'] });
    const supplierMenu = service.menu(principal(supplier));
    expect(supplierMenu.menus.map(({ module, menu }) => `${module}.${menu}`)).toEqual([
      'purchasing.supplier-portal',
    ]);
    expect(supplierMenu.scoringMethodsInUse).toEqual(service.menu(principal()).scoringMethodsInUse);
  });
});
