import { en } from '@loomtiq/ui';
import { webRoutes } from '../modules/registry';
import type { MenuResponse } from '../session/menu';
import { navigationFor } from '../shell/navigation';

/** Corporate menu reply used when a page spec checks nav labels. */
export function menuResponse(menus: MenuResponse['menus']): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: null,
    assignment: { level: 'corporate' },
    branches: [],
    menus,
    accessExpiresAt: null,
  };
}

/** Group and link labels the shell shows for these grants. */
export function navigationLabels(menus: MenuResponse['menus']): string[] {
  return navigationFor(menuResponse(menus), webRoutes).flatMap((group) =>
    group.links.map((link) => `${en[group.labelKey]} / ${en[link.labelKey]}`),
  );
}
