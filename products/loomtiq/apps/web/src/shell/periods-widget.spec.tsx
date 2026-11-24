import type { FinancialYear } from '@loomtiq/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { Component, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { webRoutes } from '../modules/registry';
import type { MenuResponse } from '../session/menu';
import { homeWidgets } from './home-widgets';
import { ScreenYearProvider } from './tab-year';

const reader = vi.hoisted(() => ({ readFinancialYears: vi.fn() }));
vi.mock('../session/financial-years', () => reader);

const state = vi.hoisted(() => ({ branchId: 'branch-a' as string | null }));
vi.mock('../session/session', () => ({
  useSession: () => ({
    status: 'ready',
    menu: {
      user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
      activeBranchId: state.branchId,
      assignment: { level: 'branch', branchId: 'branch-a' },
      branches: ['branch-a'],
      menus: [],
      accessExpiresAt: null,
    } satisfies MenuResponse,
  }),
}));

function fy(id: string, label: string, statuses: ('open' | 'closed')[]): FinancialYear {
  return {
    id,
    label,
    startsOn: '2026-04-01',
    endsOn: '2027-03-31',
    state: statuses.every((s) => s === 'closed') ? 'closed' : 'open',
    isCurrent: id === 'fy-26',
    periods: statuses.map((status, index) => ({
      id: `${id}-p${String(index + 1)}`,
      label: `${label} P${String(index + 1)}`,
      startsOn: `2026-${String(index + 4).padStart(2, '0')}-01`,
      endsOn: `2026-${String(index + 4).padStart(2, '0')}-28`,
      status,
    })),
  };
}

const current = fy('fy-26', 'FY26', ['closed', 'closed', 'open', 'open']);
const previous = fy('fy-25', 'FY25', ['closed', 'closed']);

class Catch extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <p>boundary</p> : this.props.children;
  }
}

function draw(held: FinancialYear | null = null) {
  const widget = homeWidgets(webRoutes).find((w) => w.id === 'periods');
  if (!widget) throw new Error('periods is not registered');
  const Widget = widget.component;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <UiKitProvider timeZone="Asia/Kolkata">
        <MemoryRouter>
          <ScreenYearProvider value={{ year: held, viewOnly: false }}>
            <Catch>
              <Widget />
            </Catch>
          </ScreenYearProvider>
        </MemoryRouter>
      </UiKitProvider>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);
beforeEach(() => {
  state.branchId = 'branch-a';
  reader.readFinancialYears.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

const rowTexts = () => screen.getAllByRole('listitem').map((row) => row.textContent);

describe('Periods widget', () => {
  it('lists the default year’s periods and marks the current one', async () => {
    reader.readFinancialYears.mockResolvedValue([current, previous]);
    draw();
    expect(await screen.findByText('FY26 P1')).toBeTruthy();
    expect(rowTexts()).toEqual([
      'FY26 P1 Closed',
      'FY26 P2 Closed',
      'FY26 P3 OpenCurrent',
      'FY26 P4 Open',
    ]);
  });

  it('shows the year the header holds', async () => {
    reader.readFinancialYears.mockResolvedValue([current, previous]);
    draw(previous);
    expect(await screen.findByText('FY25 P1')).toBeTruthy();
    expect(screen.queryByText('FY26 P1')).toBeNull();
  });

  it('says No periods when the company has no years', async () => {
    reader.readFinancialYears.mockResolvedValue([]);
    draw();
    expect(await screen.findByText('No periods')).toBeTruthy();
  });

  it('says No periods for a user with no branch, without reading', () => {
    state.branchId = null;
    draw();
    expect(screen.getByText('No periods')).toBeTruthy();
    expect(reader.readFinancialYears).not.toHaveBeenCalled();
  });

  it('fails into the widget boundary when the read fails', async () => {
    reader.readFinancialYears.mockRejectedValue(new Error('down'));
    draw();
    expect(await screen.findByText('boundary')).toBeTruthy();
  });
});
