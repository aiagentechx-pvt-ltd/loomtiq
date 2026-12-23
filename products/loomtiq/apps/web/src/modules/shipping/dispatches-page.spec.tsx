import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { sessionGrants } from '../../test/session-grants';
import DispatchesPage from './dispatches-page';

vi.mock('@loomtiq/shipping/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@loomtiq/shipping/ui')>();
  return {
    ...original,
    httpShippingApi: () => new original.MemoryShippingApi({ withSampleDispatches: true }),
  };
});

vi.mock('../../session/session', () =>
  import('../../test/session-grants').then((module) => module.sessionModule),
);

const viewRight = { module: 'shipping', menu: 'dispatch', actions: ['view'] };
const saveRight = { module: 'shipping', menu: 'dispatch', actions: ['view', 'save'] };

afterEach(() => {
  cleanup();
  sessionGrants.grants = [];
});

function renderPage() {
  render(
    <MemoryRouter>
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <DispatchesPage />
      </UiKitProvider>
    </MemoryRouter>,
  );
}

describe('dispatches page', () => {
  it('#980 TC5 shows Cancel dispatch on a ready dispatch to a user who may make dispatches', async () => {
    sessionGrants.grants = [saveRight];
    renderPage();

    expect(await screen.findByRole('button', { name: 'Cancel dispatch' })).toBeDefined();
  });

  it('#980 TC5 shows no Cancel dispatch to a user who may only view dispatches', async () => {
    sessionGrants.grants = [viewRight];
    renderPage();

    await screen.findByRole('button', { name: 'DSP-00001' });
    expect(screen.queryByRole('button', { name: 'Cancel dispatch' })).toBeNull();
  });

  it('#1041 TC1 shows no New dispatch to a user who may only view dispatches', async () => {
    sessionGrants.grants = [viewRight];
    renderPage();

    await screen.findByRole('button', { name: 'DSP-00001' });
    expect(screen.queryByRole('button', { name: 'New dispatch' })).toBeNull();
  });

  it('#1041 TC2 opens the form from New dispatch for a user who may make dispatches', async () => {
    sessionGrants.grants = [saveRight];
    const router = createMemoryRouter(
      [
        { path: '/shipping/dispatches', element: <DispatchesPage /> },
        { path: '/shipping/dispatches/new', element: <p>The dispatch form</p> },
      ],
      { initialEntries: ['/shipping/dispatches'] },
    );
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <RouterProvider router={router} />
      </UiKitProvider>,
    );

    await userEvent.click(await screen.findByRole('button', { name: 'New dispatch' }));

    expect(await screen.findByText('The dispatch form')).toBeDefined();
  });
});
