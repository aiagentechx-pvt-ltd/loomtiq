import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { navigationLabels } from '../../test/nav-labels';
import { sessionGrants } from '../../test/session-grants';
import { webRoutes } from '../registry';
import PassRegisterPage from './pass-register-page';

vi.mock('@loomtiq/gate/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@loomtiq/gate/ui')>();
  return { ...original, httpGateApi: () => new original.MemoryGateApi() };
});
vi.mock('../../session/session', async () => {
  const { sessionModule } = await import('../../test/session-grants');
  return sessionModule;
});

afterEach(() => {
  cleanup();
  sessionGrants.grants = [];
});

const guard = { module: 'gate', menu: 'visit', actions: ['view'] };
const receiptViewer = { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] };
const dispatchViewer = { module: 'shipping', menu: 'dispatch', actions: ['view'] };
const withoutGate = [{ module: 'gate', menu: 'dock-door', actions: ['view'] }];
const menuLabel = 'Warehouse · GRN / Gate passes';
const registerPath = '/purchasing/gate-passes';

function openPage(grants: (typeof guard)[], address = registerPath) {
  sessionGrants.grants = grants;
  const router = createMemoryRouter(
    [
      { path: registerPath, element: <PassRegisterPage /> },
      { path: '*', element: null },
    ],
    { initialEntries: [address] },
  );
  render(
    <UiKitProvider timeZone="UTC">
      <RouterProvider router={router} />
    </UiKitProvider>,
  );
  return router;
}

describe('gate pass register page', () => {
  it('#1813 TC1 keeps the filters in the address', async () => {
    const router = openPage([guard]);
    await userEvent.click(await screen.findByRole('tab', { name: 'Outbound' }));
    await userEvent.type(screen.getByRole('textbox'), '6610');
    const { pathname, search } = router.state.location;
    expect(search).toBe('?tab=outbound&search=6610');
    cleanup();

    openPage([guard], `${pathname}${search}`);

    expect(await screen.findByRole('button', { name: 'GPO-00008' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'GPO-00009' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Outbound' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox')).toHaveValue('6610');
  });

  it('#1813 TC2 hides the page without permission', async () => {
    expect(navigationLabels([guard])).toContain(menuLabel);
    expect(navigationLabels(withoutGate)).not.toContain(menuLabel);
    const route = webRoutes.find((entry) => `/${entry.path}` === registerPath);
    await expect(route?.lazy()).resolves.toMatchObject({ default: PassRegisterPage });

    openPage(withoutGate);
    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('#1813 opens the document of a pass, to read or to print', async () => {
    const router = openPage([guard, receiptViewer, dispatchViewer], `${registerPath}?tab=inbound`);
    await userEvent.click(await screen.findByRole('button', { name: 'ER-7701' }));
    expect(router.state.location.pathname).toMatch(/^\/purchasing\/gate-pass\/./);
    cleanup();

    const outbound = openPage([guard, dispatchViewer], `${registerPath}?tab=outbound`);
    await userEvent.click(await screen.findByRole('button', { name: 'Print' }));
    expect(outbound.state.location.pathname).toMatch(/^\/shipping\/dispatches\/./);
  });

  it('#1813 offers no document the person may not open', async () => {
    openPage([guard, dispatchViewer], `${registerPath}?tab=inbound`);

    expect(await screen.findByText('GP-00014 · First Supplier')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
  });
});
