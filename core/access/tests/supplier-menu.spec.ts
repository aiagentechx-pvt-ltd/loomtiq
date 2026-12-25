import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { permissions } from '../domain/permissions';
import { toMenu, type AccessPrincipal } from '../application/principal';
import { AccessService, type AccessDeps } from '../application/session';

const portalKeys = ['purchasing.supplier-portal.view', 'purchasing.supplier-portal.save'];
const catalogue = new PermissionCatalogue();
catalogue.register([
  ...permissions,
  { module: 'purchasing', menu: 'supplier-portal', action: 'view', label: 'View' },
  { module: 'purchasing', menu: 'supplier-portal', action: 'save', label: 'Save' },
  { module: 'purchasing', menu: 'expected-receipt', action: 'save', label: 'Save' },
]);

function principal(party: AccessPrincipal['party']): AccessPrincipal {
  return {
    tenantId: 't',
    userId: 'u',
    loginId: 'SUP-0001.asha',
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

const supplier = { id: 'p1', code: 'SUP-0001', name: 'Supplier One' };
const keysOf = (menu: ReturnType<typeof toMenu>) =>
  menu.menus.map((item) => `${item.module}.${item.menu}`);

describe('the menu of a supplier user (SUP-A02)', () => {
  it('SUP-A02 TC3 a supplier user sees only the supplier portal menus and its supplier', () => {
    const menu = toMenu(principal(supplier), catalogue, portalKeys);
    expect(keysOf(menu)).toEqual(['purchasing.supplier-portal']);
    expect(menu.user.party).toEqual(supplier);
  });

  it('SUP-A02 TC3 a staff menu keeps every screen and has no supplier', () => {
    const menu = toMenu(principal(null), catalogue, portalKeys);
    expect(keysOf(menu)).toEqual(
      expect.arrayContaining(['purchasing.expected-receipt', 'purchasing.supplier-portal']),
    );
    expect(keysOf(menu)).toContain('access.users');
    expect(menu.user.party).toBeNull();
  });

  it('SUP-A02 TC3 a supplier user has no menu when the host passed no portal keys', () => {
    expect(toMenu(principal(supplier), catalogue).menus).toEqual([]);
  });
});

describe('the scoring methods on the menu', () => {
  const service = (scoringMethods?: readonly string[]) =>
    new AccessService({ catalogue, scoringMethods } as unknown as AccessDeps);

  it('#1419 TC4 names the methods the host passed to staff', () => {
    expect(service(['method_a']).menu(principal(null)).scoringMethods).toEqual(['method_a']);
    expect(service().menu(principal(null))).not.toHaveProperty('scoringMethods');
  });

  it('#1419 TC4 names none to a supplier user', () => {
    expect(service(['method_a']).menu(principal(supplier))).not.toHaveProperty('scoringMethods');
  });
});
