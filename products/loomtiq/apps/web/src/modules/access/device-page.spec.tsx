import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '@loomtiq/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { navigationFor } from '../../shell/navigation';
import { assignmentAllows, routeAllowed, webRoutes } from '../registry';
import DevicePage from './device-page';

const VIEW_DEVICES = { module: 'access', menu: 'devices', actions: ['view'] };
const VIEW_USERS = { module: 'access', menu: 'users', actions: ['view'] };

const session = vi.hoisted(() => ({ menus: [] as MenuResponse['menus'] }));
vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.menus } }),
}));

function menuWith(menus: MenuResponse['menus']): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: null,
    assignment: { level: 'corporate' },
    branches: ['branch-a'],
    menus,
    accessExpiresAt: null,
  };
}

function administrationLinks(menu: MenuResponse): string[] {
  return navigationFor(menu, webRoutes)
    .filter((group) => group.key === 'administration')
    .flatMap((group) => group.links.map((link) => link.key));
}

describe('WEB-W01 devices page', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('WEB-W01 TC1 shows the Devices menu item and page to a person who holds access.devices.view', () => {
    const route = webRoutes.find((candidate) => candidate.path === 'administration/devices');
    expect(route?.permission).toBe('access.devices.view');
    expect(administrationLinks(menuWith([VIEW_DEVICES]))).toContain('devices');
    expect(route && routeAllowed(menuWith([VIEW_DEVICES]), route)).toBe(true);
  });

  it('WEB-W01 TC1 hides the Devices menu item from a branch-level person who holds the key', () => {
    const branchMenu = {
      ...menuWith([VIEW_DEVICES]),
      assignment: { level: 'branch' as const, branchId: 'branch-a' },
    };
    expect(administrationLinks(branchMenu)).not.toContain('devices');
    const route = webRoutes.find((candidate) => candidate.path === 'administration/devices');
    expect(route && assignmentAllows(route, 'branch')).toBe(false);
  });

  it('WEB-W01 TC1 hides the Devices menu item and page from a person without access.devices.view', () => {
    const route = webRoutes.find((candidate) => candidate.path === 'administration/devices');
    expect(administrationLinks(menuWith([VIEW_USERS]))).not.toContain('devices');
    expect(route && routeAllowed(menuWith([VIEW_USERS]), route)).toBe(false);
  });

  it('WEB-W01 TC1 draws the devices screen with the person grants', async () => {
    session.menus = [VIEW_DEVICES];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ['data']: [] })),
    );
    render(
      <UiKitProvider>
        <DevicePage />
      </UiKitProvider>,
    );
    expect(await screen.findByText(en['access.devices.empty'])).toBeTruthy();
    expect(screen.queryByText(en['access.devices.enrol'])).toBeNull();
  });
});
