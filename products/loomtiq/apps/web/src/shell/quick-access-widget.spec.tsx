import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { Component, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { webRoutes } from '../modules/registry';
import type { MenuResponse } from '../session/menu';
import { homeWidgets } from './home-widgets';

const fake = vi.hoisted(() => ({ read: vi.fn(), update: vi.fn() }));
vi.mock('../session/preferences', () => ({ preferencesClientFor: () => fake }));

const menu: MenuResponse = {
  user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
  activeBranchId: null,
  assignment: { level: 'corporate' },
  branches: ['branch-a'],
  menus: [
    { module: 'master-data', menu: 'organisation', actions: ['view'] },
    { module: 'workforce', menu: 'employee', actions: ['view'] },
  ],
  accessExpiresAt: null,
};
vi.mock('../session/session', () => ({ useSession: () => ({ status: 'ready', menu }) }));

const empty = {
  startOn: null,
  home: null,
  quickAccess: null,
  pinnedModules: null,
  shellLayout: null,
};

class Catch extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <p>boundary</p> : this.props.children;
  }
}

function draw() {
  const widget = homeWidgets(webRoutes).find((w) => w.id === 'quick-access');
  if (!widget) throw new Error('quick-access is not registered');
  const Widget = widget.component;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <UiKitProvider timeZone="Asia/Kolkata">
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route
              path="/"
              element={
                <Catch>
                  <Widget />
                </Catch>
              }
            />
            <Route path="/workforce/employees" element={<p>employees page</p>} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);
beforeEach(() => {
  fake.read.mockReset();
  fake.update.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('Quick access widget', () => {
  it('shows only Add when nothing is saved', async () => {
    fake.read.mockResolvedValue(empty);
    draw();
    const tiles = within(await screen.findByRole('list', { name: 'Quick access' }));
    expect(tiles.getAllByRole('button').map((b) => b.textContent)).toEqual(['Add']);
  });

  it('draws the saved screens the user holds, hides a lost one, and opens a tile', async () => {
    fake.read.mockResolvedValue({ ...empty, quickAccess: ['access.users', 'workforce.employee'] });
    draw();
    const tiles = within(await screen.findByRole('list', { name: 'Quick access' }));
    expect(tiles.getAllByRole('button').map((b) => b.textContent)).toEqual(['Employees', 'Add']);
    await userEvent.click(tiles.getByRole('button', { name: 'Employees' }));
    expect(await screen.findByText('employees page')).toBeTruthy();
  });

  it('saves an added screen to quickAccess', async () => {
    fake.read.mockResolvedValue(empty);
    fake.update.mockImplementation(async (patch) => ({ ...empty, ...patch }));
    draw();
    await userEvent.click(await screen.findByRole('button', { name: 'Add' }));
    const panel = await screen.findByRole('dialog');
    await userEvent.click(within(panel).getByRole('button', { name: 'Add Organisation' }));
    await waitFor(() =>
      expect(fake.update).toHaveBeenCalledWith({ quickAccess: ['master-data.organisation'] }),
    );
  });

  it('fails into the widget boundary when preferences do not load', async () => {
    fake.read.mockRejectedValue(new Error('down'));
    draw();
    expect(await screen.findByText('boundary')).toBeTruthy();
  });
});
