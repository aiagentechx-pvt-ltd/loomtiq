import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gateSampleDoors } from '@loomtiq/gate/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { navigationLabels } from '../../test/nav-labels';
import { sessionGrants } from '../../test/session-grants';
import { webRoutes } from '../registry';
import DockDoorsPage from './dock-doors-page';

vi.mock('@loomtiq/gate/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@loomtiq/gate/ui')>();
  return { ...original, httpGateApi: () => new original.MemoryGateApi({ withSampleDoors: true }) };
});
vi.mock('../../session/session', async () => {
  const { sessionModule } = await import('../../test/session-grants');
  return sessionModule;
});

afterEach(() => {
  cleanup();
  sessionGrants.grants = [];
});

const guard = [{ module: 'gate', menu: 'dock-door', actions: ['view'] }];
const supervisor = [{ module: 'gate', menu: 'dock-door', actions: ['view', 'save'] }];
const withoutDoors = [{ module: 'gate', menu: 'visit', actions: ['view', 'save', 'edit'] }];
const menuLabel = 'Administration / Dock doors';

function openPage(grants: typeof guard) {
  sessionGrants.grants = grants;
  render(
    <UiKitProvider timeZone="UTC">
      <DockDoorsPage />
    </UiKitProvider>,
  );
}

describe('dock doors page', () => {
  it('#2026 TC1 stands under Administration for the supervisor, who may add a door', async () => {
    expect(navigationLabels(supervisor)).toEqual([menuLabel]);
    const route = webRoutes.find((entry) => entry.path === 'administration/gate-doors');
    await expect(route?.lazy()).resolves.toMatchObject({ default: DockDoorsPage });

    openPage(supervisor);
    expect(await screen.findByRole('button', { name: 'Add door' })).toBeInTheDocument();
  });

  it('#2026 TC2 is read-only for the guard', async () => {
    openPage(guard);

    for (const door of gateSampleDoors) {
      expect(await screen.findByText(door.code)).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: 'Add door' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  });

  it('#2026 TC3 is not in the menu and shows no access without the key', () => {
    expect(navigationLabels(withoutDoors)).not.toContain(menuLabel);

    openPage(withoutDoors);
    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
  });
});
