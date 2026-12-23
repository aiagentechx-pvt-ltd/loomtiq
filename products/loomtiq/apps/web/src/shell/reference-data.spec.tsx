import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render } from '@testing-library/react';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { MemoryRouter } from 'react-router';
import { webRoutes } from '../modules/registry';
import type { MenuResponse } from '../session/menu';
import { queryClient, REFERENCE_DATA_STALE_MS } from '../session/query-client';
import { homeWidgets, useWorkingContext } from './home-widgets';

const context = vi.hoisted(() => ({ readWorkingContext: vi.fn() }));
vi.mock('../session/working-context', () => context);
const tickets = vi.hoisted(() => ({ readMyTickets: vi.fn() }));
vi.mock('../session/my-tickets', () => tickets);

const state = vi.hoisted(() => ({ branchId: 'branch-a' as string | null }));
vi.mock('../session/session', () => ({
  useSession: () => ({
    status: 'ready',
    menu: {
      accessExpiresAt: null,
      activeBranchId: state.branchId,
      assignment: { level: 'company', companyId: 'company-2' },
      branches: ['branch-a', 'branch-b'],
      menus: [],
      user: { id: 'user-2', loginId: 'EMP-0002', tenantId: 'tenant-2' },
    } satisfies MenuResponse,
  }),
}));

function ContextProbe() {
  useWorkingContext();
  return null;
}

function Widget({ id }: { id: string }) {
  const widget = homeWidgets(webRoutes).find((candidate) => candidate.id === id);
  if (!widget) throw new Error(`${id} is not registered`);
  return <widget.component />;
}

function Page({ children }: { children: React.ReactNode }) {
  return <MemoryRouter>{children}</MemoryRouter>;
}

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function draw(children: React.ReactNode) {
  return render(
    <QueryClientProvider client={client}>
      <UiKitProvider timeZone="Asia/Kolkata">
        <Page>{children}</Page>
      </UiKitProvider>
    </QueryClientProvider>,
  );
}

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function focusWindow() {
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  state.branchId = 'branch-a';
  context.readWorkingContext.mockReset().mockResolvedValue({});
  tickets.readMyTickets.mockReset().mockResolvedValue([]);
  client.clear();
});

afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

describe('PERF-T12 reference data in the shell', () => {
  it('PERF-T12 TC2 a focus 10 s after load does not refetch the context', async () => {
    draw(<ContextProbe />);
    await settle(10_000);
    await focusWindow();
    expect(context.readWorkingContext).toHaveBeenCalledTimes(1);
  });

  it('#1042 a focus 61 s after load reads the context again, so an open tab gets a changed zone', async () => {
    draw(<ContextProbe />);
    await settle(REFERENCE_DATA_STALE_MS + 1_000);
    await focusWindow();
    expect(context.readWorkingContext).toHaveBeenCalledTimes(2);
  });

  it('PERF-T12 TC2 a remount after 61 s fetches the context again', async () => {
    const first = draw(<ContextProbe />);
    await settle();
    first.unmount();
    await settle(REFERENCE_DATA_STALE_MS + 1_000);
    draw(<ContextProbe />);
    await settle();
    expect(context.readWorkingContext).toHaveBeenCalledTimes(2);
  });

  it('PERF-T12 TC2 a branch change fetches the context at once', async () => {
    const view = draw(<ContextProbe />);
    await settle();
    state.branchId = 'branch-b';
    view.rerender(
      <QueryClientProvider client={client}>
        <UiKitProvider timeZone="Asia/Kolkata">
          <Page>
            <ContextProbe />
          </Page>
        </UiKitProvider>
      </QueryClientProvider>,
    );
    await settle();
    expect(context.readWorkingContext).toHaveBeenCalledTimes(2);
  });

  it('PERF-T12 TC3 the ticket list still refetches on focus', async () => {
    draw(<Widget id="my-tickets" />);
    await settle();
    await focusWindow();
    expect(tickets.readMyTickets).toHaveBeenCalledTimes(2);
  });

  it('PERF-T12 TC3 the shared query client keeps its defaults, so the helpdesk count and the profile refetch on focus', () => {
    expect(queryClient.getDefaultOptions().queries).toEqual({ retry: false });
  });
});
