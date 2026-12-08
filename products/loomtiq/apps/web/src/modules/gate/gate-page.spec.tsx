import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryGateApi } from '@loomtiq/gate/ui';
import { MemoryPurchasingApi, receivingSamplePeople } from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { navigationLabels } from '../../test/nav-labels';
import GatePage from './gate-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({
    grants: [],
  }),
);

vi.mock('@loomtiq/gate/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/gate/ui')>()),
  httpGateApi: () => new MemoryGateApi(),
}));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () =>
    new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

afterEach(() => {
  cleanup();
  session.grants = [];
});

function renderPage() {
  render(
    <UiKitProvider timeZone="UTC">
      <GatePage />
    </UiKitProvider>,
  );
}

describe('gate page', () => {
  it('#123 TC7 shows AccessDenied without gate.visit.view', async () => {
    session.grants = [{ module: 'purchasing', menu: 'expected-receipt', actions: ['view'] }];
    renderPage();
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('#123 TC8 places Gate entry before Inbound in Warehouse · GRN', () => {
    expect(
      navigationLabels([
        { module: 'gate', menu: 'visit', actions: ['view'] },
        { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] },
      ]),
    ).toEqual(['Warehouse · GRN / Gate entry', 'Warehouse · GRN / Inbound control tower']);
  });
});
