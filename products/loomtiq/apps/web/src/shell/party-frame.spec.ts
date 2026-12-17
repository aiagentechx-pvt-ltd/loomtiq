import type { MenuResponse } from '../session/menu';
import { navigationFor } from './navigation';
import { partyFrame, supplierHomePath } from './party-frame';
import { webRoutes } from '../modules/registry';
import { toScopeSwitcher } from './scope-view';

function menu(party: MenuResponse['user']['party']): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'SUP-0001.asha', tenantId: 'tenant-1', party },
    activeBranchId: 'branch-a',
    assignment: { level: 'branch', branchId: 'branch-a' },
    branches: ['branch-a'],
    menus: [{ module: 'purchasing', menu: 'supplier-portal', actions: ['view'] }],
    accessExpiresAt: null,
    organisationName: 'Northwind',
  };
}

const supplier = { id: 'party-1', code: 'SUP-0001', name: 'Asha Traders' };

describe('supplier portal frame', () => {
  it('SUP-W03 TC1 shows the supplier name and code in the header, not the organisation', () => {
    const frame = partyFrame(menu(supplier));
    const scope = { ...toScopeSwitcher(menu(supplier), true), ...frame?.scope };
    expect(scope.company).toBe('Asha Traders (SUP-0001)');
    expect(scope.organisation).toBeUndefined();
  });

  it('SUP-W03 TC1 labels the product Supplier portal and draws top and rail in ink', () => {
    const frame = partyFrame(menu(supplier));
    expect(frame?.productLabelKey).toBe('purchasing.supplierPortal.crumb');
    expect(frame?.colours).toEqual({ topColour: 'ink', railColour: 'ink' });
  });

  it('SUP-W03 TC1 starts at the supplier home and lists only portal pages', () => {
    const frame = partyFrame(menu(supplier));
    expect(frame?.home).toBe(supplierHomePath);
    expect(supplierHomePath).toBe('/purchasing/supplier');
    const links = navigationFor(menu(supplier), webRoutes).flatMap((group) =>
      group.links.map((link) => link.key),
    );
    expect(links).toEqual(['supplier']);
  });

  it('SUP-W03 TC1 puts the portal link under its own Supplier portal group', () => {
    const groups = navigationFor(menu(supplier), webRoutes);
    expect(groups.map((group) => group.labelKey)).toEqual(['purchasing.supplierPortal.crumb']);
    expect(groups.map((group) => group.key)).not.toContain('purchasing');
  });

  it('SUP-W03 TC2 shows a staff role holding the portal key no portal link', () => {
    expect(navigationFor(menu(null), webRoutes)).toEqual([]);
    expect(navigationFor(menu(undefined), webRoutes)).toEqual([]);
  });

  it('SUP-W03 TC2 leaves a staff menu without a party frame', () => {
    expect(partyFrame(menu(null))).toBeNull();
    expect(partyFrame(menu(undefined))).toBeNull();
  });
});
