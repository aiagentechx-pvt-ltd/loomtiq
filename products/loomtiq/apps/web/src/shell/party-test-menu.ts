import type { MenuResponse } from '../session/menu';

/** A supplier user's menu for the party specs: one supplier, one branch, the portal menu only. */
export const supplierMenu: MenuResponse = {
  user: {
    id: 'user-1',
    loginId: 'SUP-0001.asha',
    tenantId: 'tenant-1',
    party: { id: 'party-1', code: 'SUP-0001', name: 'Asha Traders' },
  },
  activeBranchId: 'branch-a',
  assignment: { level: 'branch', branchId: 'branch-a' },
  branches: ['branch-a'],
  menus: [{ module: 'purchasing', menu: 'supplier-portal', actions: ['view'] }],
  accessExpiresAt: null,
};
