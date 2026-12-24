import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../session/menu';
import { supportModules, withHelpdesk } from './helpdesk';

const RAISE = { module: 'support', menu: 'tickets', actions: ['save'] };
const RAISE_AND_READ = { module: 'support', menu: 'tickets', actions: ['view', 'save'] };
const Workforce = { module: 'workforce', menu: 'employee', actions: ['view'] };

function menu(menus: MenuResponse['menus']): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: 'branch-a',
    assignment: { level: 'branch', branchId: 'branch-a' },
    branches: ['branch-a'],
    menus,
    accessExpiresAt: null,
  };
}

function stubCount(total: number) {
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify({ data: { rows: [], total } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderHelpdesk(grants: MenuResponse['menus']) {
  const bar = withHelpdesk(undefined, menu(grants), undefined);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <UiKitProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  {bar?.helpdesk}
                  <Where />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>
    </QueryClientProvider>,
  );
  return bar;
}

const helpdesk = () => screen.getByRole('button', { name: 'Helpdesk' });

function openMenu() {
  fireEvent.mouseDown(helpdesk());
  fireEvent.click(helpdesk());
}

describe('footer Helpdesk menu', () => {
  it('is not drawn without support.tickets.save, and the status bar is left as it was', () => {
    const base = { version: '4.12' };
    expect(withHelpdesk(base, menu([Workforce]), undefined)).toBe(base);
    expect(withHelpdesk(undefined, menu([Workforce]), undefined)).toBeUndefined();
    expect(
      withHelpdesk(
        undefined,
        menu([{ module: 'support', menu: 'tickets', actions: ['view'] }]),
        undefined,
      ),
    ).toBeUndefined();
    expect(withHelpdesk(base, menu([RAISE]), undefined)).toMatchObject({ version: '4.12' });
  });

  it('offers Raise a ticket and My tickets with the open count, and no User manuals', async () => {
    const fetchMock = stubCount(3);
    renderHelpdesk([RAISE_AND_READ, Workforce]);
    expect(helpdesk()).toHaveAttribute('aria-expanded', 'false');
    openMenu();
    const list = within(await screen.findByRole('menu', { name: 'Helpdesk' }));
    expect(list.getByRole('menuitem', { name: /Raise a ticket/ })).toBeTruthy();
    expect(await list.findByText('3 open')).toBeTruthy();
    expect(list.getByRole('menuitem', { name: /My tickets/ })).toHaveTextContent('My tickets');
    expect(list.queryByText(/manual/i)).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      '/support/tickets?scope=mine&page=1&pageSize=25&status=open',
      { credentials: 'same-origin' },
    );
  });

  it('opens My tickets at /helpdesk/tickets', async () => {
    stubCount(0);
    renderHelpdesk([RAISE_AND_READ]);
    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: /My tickets/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/helpdesk/tickets');
  });

  it('offers only Raise a ticket to someone who cannot read tickets, and reads no count', async () => {
    const fetchMock = stubCount(3);
    renderHelpdesk([RAISE]);
    openMenu();
    const list = within(await screen.findByRole('menu', { name: 'Helpdesk' }));
    expect(list.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Raise a ticket',
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('closes the menu on Escape with focus back on Helpdesk', async () => {
    stubCount(0);
    renderHelpdesk([RAISE_AND_READ]);
    helpdesk().focus();
    openMenu();
    const list = await screen.findByRole('menu', { name: 'Helpdesk' });
    expect(helpdesk()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(list, { key: 'Escape', code: 'Escape' });
    await waitFor(() => {
      expect(helpdesk()).toHaveAttribute('aria-expanded', 'false');
    });
    expect(document.activeElement).toBe(helpdesk());
  });

  it('opens the raise panel and puts focus back on Helpdesk when it closes', async () => {
    stubCount(0);
    renderHelpdesk([RAISE_AND_READ, Workforce]);
    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: /Raise a ticket/ }));
    expect(await screen.findByRole('form', { name: 'Raise a ticket' })).toBeTruthy();
    const closes = screen.getAllByRole('button', { name: 'Close' });
    fireEvent.click(closes.at(-1) as HTMLElement);
    await waitFor(() => {
      expect(document.activeElement).toBe(helpdesk());
    });
  });

  it('lists the modules the person holds a screen in, by their navigation names', () => {
    const t = (key: string) =>
      ({
        'nav.workforce': 'Workforce',
        'support.views': 'Support',
        'integration.crumb': 'Connectors',
      })[key] ?? key;
    expect(
      supportModules(
        menu([
          Workforce,
          RAISE,
          { module: 'audit', menu: 'security-events', actions: ['view'] },
          { module: 'integration', menu: 'delivery', actions: ['view'] },
        ]),
        t,
      ),
    ).toEqual([
      { id: 'workforce', label: 'Workforce' },
      { id: 'support', label: 'Support' },
      { id: 'audit', label: 'audit' },
      { id: 'integration', label: 'Connectors' },
    ]);
  });
});
