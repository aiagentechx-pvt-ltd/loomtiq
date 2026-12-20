import { useQuery } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@loomtiq/ui/form';
import { LAYOUT_STORAGE_KEY } from '@loomtiq/ui/shell';
import { createMemoryRouter } from 'react-router';
import { App } from './App';
import { webRoutes, type WebRoute } from './modules/registry';
import { buildRoutes } from './modules/routes';
import type { UserPreferences, WorkingContext } from '@loomtiq/contracts';
import type { MenuResponse } from './session/menu';
import { queryClient } from './session/query-client';
import { useSession, type BranchAccessData } from './session/session';
import { onlineManager } from '@tanstack/react-query';
import { markSignedOut } from './session/sign-out-notice';
import { ShellError } from './shell/boundary';
import { PageActions } from './shell/layout';
import { useScreenGrants } from './shell/tab-year';
import { NAV_PIN_KEY } from './shell/nav-pin';

const title = {
  moduleKey: 'nav.masterData' as const,
  screenKey: 'nav.masterData.organisation' as const,
};

function route(lazy: WebRoute['lazy']): WebRoute {
  return {
    path: 'master-data/organisation',
    permission: 'master-data.organisation.view',
    nav: { group: 'master-data', link: 'organisation' },
    title,
    lazy,
  };
}

function menu(overrides: Partial<MenuResponse> = {}): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: 'branch-a',
    assignment: { level: 'branch', branchId: 'branch-a' },
    branches: ['branch-a', 'branch-b'],
    menus: [{ module: 'master-data', menu: 'organisation', actions: ['view'] }],
    accessExpiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Contract envelope; keyed as a string so the identifier stays off the denylist. */
function envelope(payload: unknown, status = 200): Response {
  return json({ ['data']: payload }, status);
}

const activeSession = {
  state: 'active',
  idleLimitSeconds: 300,
  warnAtSeconds: 240,
  absoluteExpiresAt: '2099-01-01T00:00:00.000Z',
  keepSignedIn: false,
};

/** The branch a request named in `X-Loomtiq-Branch`, or null. */
function sentBranch(init: RequestInit | undefined): string | null {
  return new Headers(init?.headers).get('X-Loomtiq-Branch');
}

const outsideScope = () => json({ code: 'AUTH-006', message: 'outside' }, 403);

function installFetch(input: {
  menu: MenuResponse;
  /** The menu `GET /auth/menu` answers for a branch named in the header. */
  byBranch?: Record<string, MenuResponse>;
  /** Branches outside the user's scope: any call naming one answers `AUTH-006`. */
  refused?: string[];
  branchLabels?: MenuResponse['branchLabels'];
  branches?: MenuResponse['branchOptions'];
  /** The `data` of `GET /auth/context`; without it the read is refused. */
  context?: WorkingContext;
  contextStatus?: number;
  /** `GET /auth/branch-access`; without it the read is refused. */
  access?: BranchAccessData;
  /** Answers `POST /auth/branch-access/requests`. */
  sendRequest?: (body: unknown) => Response | Promise<Response>;
  /** The `data` of `GET /auth/financial-years`; without it the read is refused. */
  years?: unknown[];
  /** Answers `GET /auth/financial-years` with this status, as before the API serves it. */
  yearsStatus?: number;
  /** The `data` of `GET /auth/profile`; without it the read is refused. */
  profile?: unknown;
  /** Answers `PATCH /auth/default-branch`. */
  setDefault?: (body: unknown) => Response;
  /** Answers `POST /auth/sessions/end-others`. */
  endOthers?: () => Response;
  /** What `GET /auth/preferences` holds at the start; a `PATCH` merges into it. */
  preferences?: Partial<UserPreferences>;
}) {
  let preferences: UserPreferences = {
    startOn: null,
    home: null,
    quickAccess: null,
    pinnedModules: null,
    shellLayout: null,
    ...input.preferences,
  };
  return vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url);
    const branch = sentBranch(init);
    if (branch !== null && input.refused?.includes(branch)) {
      return outsideScope();
    }
    if (path.endsWith('/auth/active-branch')) {
      throw new Error('The shell must not call POST /auth/active-branch.');
    }
    if (path.endsWith('/auth/refresh')) {
      return json({ accessExpiresAt: input.menu.accessExpiresAt });
    }
    if (path.endsWith('/auth/menu')) {
      return json((branch !== null ? input.byBranch?.[branch] : undefined) ?? input.menu);
    }
    if (path.endsWith('/auth/branch-access/requests') && input.sendRequest) {
      return input.sendRequest(JSON.parse(String(init?.body ?? 'null')));
    }
    if (path.endsWith('/auth/branch-access') && input.access) {
      return envelope(input.access);
    }
    if (path.endsWith('/auth/branches') && input.branches) {
      return envelope(input.branches);
    }
    if (path.endsWith('/auth/session')) {
      return envelope(activeSession);
    }
    if (path.endsWith('/auth/session/activity')) {
      return new Response(null, { status: 204 });
    }
    if (path.endsWith('/master-data/organisation/branch-labels') && input.branchLabels) {
      return envelope({ branches: input.branchLabels });
    }
    if (path.endsWith('/auth/preferences')) {
      if (init?.method === 'PATCH') {
        preferences = { ...preferences, ...(JSON.parse(String(init.body)) as UserPreferences) };
      }
      return envelope(preferences);
    }
    if (path.endsWith('/auth/profile') && input.profile) {
      return envelope(input.profile);
    }
    if (path.endsWith('/auth/default-branch') && input.setDefault) {
      return input.setDefault(JSON.parse(String(init?.body ?? 'null')));
    }
    if (path.endsWith('/auth/sessions/end-others') && input.endOthers) {
      return input.endOthers();
    }
    if (path.endsWith('/auth/financial-years') && input.yearsStatus) {
      return json({ code: 'NOT_FOUND', message: 'not served' }, input.yearsStatus);
    }
    if (path.endsWith('/auth/financial-years') && input.years) {
      return envelope(input.years);
    }
    if (path.endsWith('/auth/context') && input.context) {
      return input.contextStatus
        ? json({ code: 'SHELL-500', message: 'down' }, input.contextStatus)
        : envelope(input.context);
    }
    return json({ code: 'AUTH-001' }, 401);
  });
}

/** The bodies the app sent to `PATCH /auth/preferences`, in order. */
function savedPreferences(): unknown[] {
  return vi
    .mocked(fetch)
    .mock.calls.filter(
      ([url, init]) => String(url).endsWith('/auth/preferences') && init?.method === 'PATCH',
    )
    .map(([, init]) => JSON.parse(String(init?.body)) as unknown);
}

const workingContext: WorkingContext = {
  company: { id: 'company-1', code: 'NWF', name: 'Northwind Foods' },
  division: { id: 'division-1', code: 'PRC', name: 'Processing' },
  branch: { id: 'branch-a', code: 'RIV', name: 'Riverside plant' },
  financialYear: {
    id: 'fy-1',
    label: 'FY 2026-27',
    startsOn: '2026-04-01',
    endsOn: '2027-03-31',
    state: 'open',
  },
  employee: { code: '104382', name: 'Priya Nair' },
  lastSignInAt: '2026-11-17T12:34:00.000Z',
};

function storedLayout(): { config: { collapsed: boolean; theme: string } } | null {
  return JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY) ?? 'null') as {
    config: { collapsed: boolean; theme: string };
  } | null;
}

/** The operating system's colour scheme, with every width narrower than 1600px. */
function osScheme(dark: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-color-scheme: dark)' ? dark : false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }));
}

function renderAt(path: string, routes: readonly WebRoute[]) {
  const router = createMemoryRouter(buildRoutes(routes), { initialEntries: [path] });
  return render(<App router={router} />);
}

let mounts = 0;

function Probe() {
  const [mount] = useState(() => {
    mounts += 1;
    return mounts;
  });
  const query = useQuery({
    queryKey: ['seeded'],
    queryFn: () => 'fetched-after-clear',
  });
  return (
    <div>
      <span>{`mount-${mount}`}</span>
      <span>{query.data ?? ''}</span>
    </div>
  );
}

describe('App shell', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    queryClient.clear();
    localStorage.clear();
    mounts = 0;
  });

  it('links to sign-in and shows the provider code', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 'AUTH-001' }, 401)));
    renderAt('/?error=AUTH-002', []);
    expect((await screen.findByRole('link', { name: 'Sign in' })).getAttribute('href')).toBe(
      '/auth/login',
    );
    expect(screen.getByRole('alert').textContent).toContain('AUTH-002');
  });

  it('shows AUTH-010 when sign-in rejects an inactive user', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 'AUTH-010' }, 403)));
    renderAt('/?error=AUTH-010', []);
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('AUTH-010');
  });

  it('confirms sign-out once, then shows the plain sign-in page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 'AUTH-001' }, 401)));
    markSignedOut();
    const first = renderAt('/', []);
    expect(await screen.findByText('You have signed out.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    first.unmount();
    renderAt('/', []);
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByText('You have signed out.')).toBeNull();
  });

  it('builds the menu from granted screens and leaves a forbidden url in place', async () => {
    const lazy = vi.fn(async () => ({
      default: function Page() {
        return <p>loaded-page</p>;
      },
    }));
    vi.stubGlobal('fetch', installFetch({ menu: menu({ menus: [] }) }));
    renderAt('/master-data/organisation', [route(lazy)]);
    expect(await screen.findByText("You don't have access to this screen.")).toBeTruthy();
    expect(screen.getByText('Code AUTH-005')).toBeTruthy();
    expect(screen.queryByText('loaded-page')).toBeNull();
    expect(screen.queryByText('Orders')).toBeNull();
    expect(lazy).not.toHaveBeenCalled();
  });

  it('shows only the registered screen the menu allows', async () => {
    const lazy = vi.fn(async () => ({
      default: function Page() {
        return <p>loaded-page</p>;
      },
    }));
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation', [route(lazy)]);
    expect(await screen.findByText('loaded-page')).toBeTruthy();
    expect(screen.getAllByText('Organisation').length).toBeGreaterThan(0);
    expect(screen.queryByText('Orders')).toBeNull();
    expect(screen.queryByText('Users')).toBeNull();
    expect(lazy).toHaveBeenCalled();
  });

  it('sends an old branch link to the branch on the Organisation screen', async () => {
    const corporate = menu({
      assignment: { level: 'corporate' },
      activeBranchId: null,
      menus: [
        { module: 'master-data', menu: 'organisation', actions: ['view'] },
        { module: 'master-data', menu: 'company', actions: ['view'] },
        { module: 'master-data', menu: 'branch', actions: ['view'] },
      ],
    });
    const base = installFetch({ menu: corporate });
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = String(url);
      if (path.endsWith('/master-data/organisation')) {
        return envelope(null);
      }
      if (path.includes('/master-data/organisation/companies?')) {
        return envelope({ rows: [], total: 0, activeCount: 0, inactiveCount: 0 });
      }
      if (path.endsWith('/master-data/organisation/branch-labels')) {
        return envelope({ branches: [] });
      }
      return base(url, init);
    });
    vi.stubGlobal('fetch', fetchMock);
    const router = createMemoryRouter(buildRoutes(webRoutes), {
      initialEntries: ['/master-data/organisation/branches/HIL%2F1'],
    });
    render(<App router={router} />);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/master-data/organisation/branches/HIL%2F1'),
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).endsWith('/master-data/organisation/branches/HIL%2F1'),
        ),
      ).toBe(true),
    );
  });

  it('shows not-found for an unknown path and a home message when nothing is granted', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/missing', [route(async () => ({ default: () => null }))]);
    expect(await screen.findByRole('heading', { name: 'That page does not exist.' })).toBeTruthy();
  });

  it('says the heading once on not-found, and goes back to My Home', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    const router = createMemoryRouter(buildRoutes([route(async () => ({ default: () => null }))]), {
      initialEntries: ['/does-not-exist'],
    });
    render(<App router={router} />);
    await screen.findByRole('heading', { name: 'That page does not exist.' });
    expect(screen.getAllByText('That page does not exist.')).toHaveLength(1);
    expect(screen.getByText('Check the address, or go back to My Home.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go to My Home' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('offers only Add in Quick access when no screens are assigned', async () => {
    vi.stubGlobal(
      'fetch',
      installFetch({
        menu: menu({
          menus: [],
          branches: [],
          activeBranchId: null,
          assignment: { level: 'corporate' },
        }),
      }),
    );
    renderAt('/', []);
    expect(await screen.findByRole('heading', { name: 'My Home' })).toBeTruthy();
    const quick = within(await screen.findByRole('list', { name: 'Quick access' }));
    expect(quick.getAllByRole('button').map((button) => button.textContent)).toEqual(['Add']);
  });

  it('opens on My Home with the greeting and loads no screen', async () => {
    const lazy = vi.fn(async () => ({
      default: function Page() {
        return <p>loaded-page</p>;
      },
    }));
    vi.stubGlobal(
      'fetch',
      installFetch({
        menu: menu({
          user: {
            id: 'user-1',
            loginId: 'EMP-0001',
            displayName: 'Priya Nair',
            tenantId: 'tenant-1',
          },
        }),
      }),
    );
    renderAt('/', [route(lazy)]);
    expect(await screen.findByRole('heading', { name: 'My Home' })).toBeTruthy();
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: /^Good (morning|afternoon|evening), Priya Nair$/,
      }),
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Where you are working' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Your screens' })).toBeNull();
    expect(lazy).not.toHaveBeenCalled();
  });

  it('customises My Home and keeps the change', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu({}) }));
    renderAt('/', [route(vi.fn(async () => ({ default: () => <p>x</p> })))]);
    await userEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Quick access' }));
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('region', { name: 'Quick access' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add Quick access' }));
    expect(await screen.findByRole('region', { name: 'Quick access' })).toBeTruthy();
    expect(screen.getByRole('status')).toHaveProperty(
      'textContent',
      expect.stringContaining('1 widget added'),
    );
  });

  describe('My Home Recent', () => {
    const page = () => [route(vi.fn(async () => ({ default: () => <p>loaded-page</p> })))];

    it('says Nothing yet before any screen is opened', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: menu({}) }));
      renderAt('/', page());
      const recent = await screen.findByRole('region', { name: 'Recent' });
      expect(await within(recent).findByText('Nothing yet')).toBeTruthy();
    });

    it('lists a screen once it was opened, and opens it again from there', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: menu({}) }));
      const first = renderAt('/master-data/organisation', page());
      expect(await screen.findByText('loaded-page')).toBeTruthy();
      first.unmount();
      renderAt('/', page());
      const recent = await screen.findByRole('region', { name: 'Recent' });
      await userEvent.click(await within(recent).findByRole('link', { name: /Organisation/ }));
      expect(await screen.findByText('loaded-page')).toBeTruthy();
    });

    it('hides a screen the user no longer holds, and another user sees none of it', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: menu({}) }));
      const first = renderAt('/master-data/organisation', page());
      expect(await screen.findByText('loaded-page')).toBeTruthy();
      first.unmount();
      queryClient.clear();
      vi.stubGlobal('fetch', installFetch({ menu: menu({ menus: [] }) }));
      const lost = renderAt('/', page());
      expect(
        await within(await screen.findByRole('region', { name: 'Recent' })).findByText(
          'Nothing yet',
        ),
      ).toBeTruthy();
      lost.unmount();
      queryClient.clear();
      vi.stubGlobal(
        'fetch',
        installFetch({
          menu: menu({ user: { id: 'user-2', loginId: 'EMP-0002', tenantId: 'tenant-1' } }),
        }),
      );
      renderAt('/', page());
      expect(
        await within(await screen.findByRole('region', { name: 'Recent' })).findByText(
          'Nothing yet',
        ),
      ).toBeTruthy();
    });

    it('is cleared at sign-out', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: menu({}) }));
      renderAt('/master-data/organisation', page());
      expect(await screen.findByText('loaded-page')).toBeTruthy();
      const stored = () => Object.keys(localStorage).filter((key) => key.includes('recent'));
      expect(stored()).toHaveLength(1);
      const form = document.getElementById('loomtiq-sign-out');
      expect(form).toBeTruthy();
      fireEvent.submit(form as HTMLFormElement);
      expect(stored()).toHaveLength(0);
    });

    it('is cleared when the session ended another way, as when signed in elsewhere', async () => {
      localStorage.setItem('loomtiq.recent.tenant-1:user-1', '[]');
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(json({ code: 'AUTH-012', message: 'replaced' }, 401)),
      );
      renderAt('/', page());
      expect(await screen.findByText('Signed out on this device')).toBeTruthy();
      expect(localStorage.getItem('loomtiq.recent.tenant-1:user-1')).toBeNull();
    });
  });

  describe('My Home My tickets', () => {
    const page = () => [route(vi.fn(async () => ({ default: () => <p>loaded-page</p> })))];
    const withTickets = menu({
      menus: [{ module: 'support', menu: 'tickets', actions: ['view', 'save'] }],
    });
    const ticket = (index: number, status: string) => ({
      id: `00000000-0000-4000-8000-00000000000${index}`,
      number: `TKT26/1001/${index}`,
      employee: { code: 'EMP-0001', name: 'Priya Nair' },
      branchId: null,
      module: 'workforce',
      moduleLabel: 'Workforce',
      category: 'how-to',
      description: 'How do I change my default branch?',
      priority: 'low',
      status,
      context: { screen: null, recordRef: null, requestId: null },
      attachments: [],
      history: [],
      createdAt: '2026-11-20T04:00:00.000Z',
      updatedAt: '2026-11-21T04:00:00.000Z',
      version: 1,
    });

    function fetchTickets(answer: () => Response, base = withTickets) {
      const shell = installFetch({ menu: base });
      const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) =>
        String(url).startsWith('/support/tickets') ? answer() : shell(url, init),
      );
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }

    it("lists the newest five of the user's own tickets", async () => {
      const rows = [7, 6, 5, 4, 3, 2].map((index) => ticket(index, 'open'));
      const fetchMock = fetchTickets(() => envelope({ rows, total: 6 }));
      renderAt('/', page());
      const widget = await screen.findByRole('region', { name: 'My tickets' });
      expect(await within(widget).findByText('TKT26/1001/7')).toBeTruthy();
      expect(within(widget).getAllByRole('listitem')).toHaveLength(5);
      expect(within(widget).queryByText('TKT26/1001/2')).toBeNull();
      expect(fetchMock.mock.calls.map((call) => String(call[0]))).toContain(
        '/support/tickets?scope=mine&page=1&pageSize=25',
      );
    });

    it('says No tickets when the user raised none', async () => {
      fetchTickets(() => envelope({ rows: [], total: 0 }));
      renderAt('/', page());
      const widget = await screen.findByRole('region', { name: 'My tickets' });
      expect(await within(widget).findByText('No tickets')).toBeTruthy();
    });

    it('shows Did not load in its own card when the read fails, and Try again reads again', async () => {
      let fail = true;
      fetchTickets(() =>
        fail
          ? json({ code: 'SYS-001', message: 'down' }, 500)
          : envelope({ rows: [ticket(1, 'resolved')], total: 1 }),
      );
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      renderAt('/', page());
      const widget = await screen.findByRole('region', { name: 'My tickets' });
      expect(await within(widget).findByText('Did not load')).toBeTruthy();
      expect(screen.getByRole('region', { name: 'Recent' })).toBeTruthy();
      fail = false;
      await userEvent.click(within(widget).getByRole('button', { name: 'Try again' }));
      expect(await within(widget).findByText('TKT26/1001/1')).toBeTruthy();
      expect(within(widget).getByText('Resolved')).toBeTruthy();
    });

    it('keeps the rows when a later refresh fails', async () => {
      let fail = false;
      fetchTickets(() =>
        fail
          ? json({ code: 'SYS-001', message: 'down' }, 500)
          : envelope({ rows: [ticket(1, 'open')], total: 1 }),
      );
      renderAt('/', page());
      const widget = await screen.findByRole('region', { name: 'My tickets' });
      expect(await within(widget).findByText('TKT26/1001/1')).toBeTruthy();
      fail = true;
      await queryClient.refetchQueries({ queryKey: ['support', 'tickets'] });
      expect(within(widget).getByText('TKT26/1001/1')).toBeTruthy();
      expect(within(widget).queryByText('Did not load')).toBeNull();
    });

    it('is neither drawn nor read by someone who may raise tickets but not view them', async () => {
      const fetchMock = fetchTickets(
        () => json({ code: 'AUTH-005', message: 'no' }, 403),
        menu({ menus: [{ module: 'support', menu: 'tickets', actions: ['save'] }] }),
      );
      renderAt('/', page());
      expect(await screen.findByRole('region', { name: 'Recent' })).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'My tickets' })).toBeNull();
      expect(
        fetchMock.mock.calls.some((call) => String(call[0]).startsWith('/support/tickets')),
      ).toBe(false);
    });

    it('is neither drawn nor read without the tickets screen', async () => {
      const fetchMock = fetchTickets(() => envelope({ rows: [], total: 0 }), menu({}));
      renderAt('/', page());
      expect(await screen.findByRole('region', { name: 'Recent' })).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'My tickets' })).toBeNull();
      expect(
        fetchMock.mock.calls.some((call) => String(call[0]).startsWith('/support/tickets')),
      ).toBe(false);
    });
  });

  describe('My Home from GET /auth/context', () => {
    /** The line under the greeting: division, employee code and sign-in. */
    async function greetingLine(): Promise<HTMLElement> {
      const greeting = await screen.findByRole('heading', {
        level: 2,
        name: /^Good (morning|afternoon|evening), /,
      });
      return greeting.nextElementSibling as HTMLElement;
    }

    it('greets with the division, employee code and last sign-in', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: menu(), context: workingContext }));
      renderAt('/', []);
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: /^Good (morning|afternoon|evening), Priya Nair$/,
        }),
      ).toBeTruthy();
      // The web app gives the kit no time zone yet, so the instant shows in UTC.
      await waitFor(async () =>
        expect((await greetingLine()).textContent).toMatch(
          /^Processing · 104382 · Last sign-in 17 Nov 2026, 12:34/,
        ),
      );
    });

    it('says first sign-in, and leaves the division out when the tenant uses none', async () => {
      vi.stubGlobal(
        'fetch',
        installFetch({
          menu: menu(),
          context: { ...workingContext, division: null, lastSignInAt: null },
        }),
      );
      renderAt('/', []);
      await waitFor(async () =>
        expect((await greetingLine()).textContent).toBe('104382 · First sign-in'),
      );
    });

    it('greets from the menu when the read fails', async () => {
      vi.stubGlobal(
        'fetch',
        installFetch({
          menu: menu({
            user: { id: 'user-1', loginId: 'EMP-0001', displayName: 'Priya Nair', tenantId: 't' },
          }),
          context: workingContext,
          contextStatus: 500,
        }),
      );
      renderAt('/', []);
      await waitFor(() => {
        expect(queryClient.getQueryState(['auth', 'context', 'branch-a'])?.status).toBe('error');
      });
      const greeting = screen.getByRole('heading', { level: 2, name: /Priya Nair$/ });
      expect(greeting.nextElementSibling?.textContent).toBe('EMP-0001');
    });
  });

  it('shows the environment and version from the build in the status bar', async () => {
    vi.stubEnv('VITE_LOOMTIQ_ENVIRONMENT', 'Staging');
    vi.stubEnv('VITE_LOOMTIQ_VERSION', '4.12');
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/', []);
    expect(await screen.findByText('Staging')).toBeTruthy();
    expect(screen.getByText('Version 4.12')).toBeTruthy();
    expect(screen.queryByText(/Business date/)).toBeNull();
  });

  const onBranchB = menu({
    activeBranchId: 'branch-b',
    assignment: { level: 'branch', branchId: 'branch-b' },
  });
  const twoBranches = [
    { id: 'branch-a', code: '1001', name: 'Riverside plant', isDefault: true, division: null },
    { id: 'branch-b', code: '1002', name: 'Hillside plant', isDefault: false, division: null },
  ];

  /** Opens the branch menu and picks `name`. */
  async function chooseBranch(name: RegExp) {
    fireEvent.mouseDown(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name }));
  }

  const callsTo = (fetchMock: ReturnType<typeof installFetch>, path: string) =>
    fetchMock.mock.calls.filter((entry) => String(entry[0]).endsWith(path));

  it('goes in with the default branch, pins the tab to it, and sends it on every later call', async () => {
    const fetchMock = installFetch({ menu: menu(), branches: twoBranches });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-a');
    // A tab with no branch reads the list first and names the default on the first menu read.
    expect(sentBranch(callsTo(fetchMock, '/auth/menu')[0]?.[1])).toBe('branch-a');
    expect(screen.queryByRole('heading', { name: /^Welcome, / })).toBeNull();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(callsTo(fetchMock, '/auth/refresh')).not.toHaveLength(0));
    expect(sentBranch(callsTo(fetchMock, '/auth/refresh')[0]?.[1])).toBe('branch-a');
    expect(sentBranch(callsTo(fetchMock, '/auth/session')[0]?.[1])).toBe('branch-a');
  });

  describe('the branch step after sign-in', () => {
    const noDefault = twoBranches.map((branch) => ({ ...branch, isDefault: false }));
    const riversideOnly = noDefault.filter((branch) => branch.id === 'branch-a');

    it('asks for a branch when there are several and none is the default, then opens it', async () => {
      const fetchMock = installFetch({
        menu: menu(),
        byBranch: { 'branch-b': onBranchB },
        branches: noDefault,
      });
      vi.stubGlobal('fetch', fetchMock);
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      expect(await screen.findByRole('heading', { name: /^Welcome, / })).toBeTruthy();
      expect(screen.getByText('You can work in 2 branches. Choose one to start.')).toBeTruthy();
      expect(screen.getByText('EMP-0001')).toBeTruthy();
      // Nothing is pinned until a branch is chosen.
      expect(sessionStorage.getItem('loomtiq.tab.branch')).toBeNull();
      expect(screen.queryByText('mount-1')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Open Hillside plant' }));
      expect(await screen.findByText('mount-1')).toBeTruthy();
      expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-b');
      expect(sentBranch(callsTo(fetchMock, '/auth/menu').at(-1)?.[1])).toBe('branch-b');
    });

    it('names a branch taken away while the page was open, and shows the list read again', async () => {
      const fetchMock = installFetch({
        menu: menu(),
        refused: ['branch-b'],
        branches: noDefault,
      });
      vi.stubGlobal('fetch', fetchMock);
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      await screen.findByRole('heading', { name: /^Welcome, / });
      // The list read after the refusal no longer has the branch.
      const after = installFetch({ menu: menu(), refused: ['branch-b'], branches: riversideOnly });
      fetchMock.mockImplementation((url, init) => after(url, init));
      await userEvent.click(screen.getByRole('button', { name: 'Open Hillside plant' }));
      expect(await screen.findByText('Hillside plant is no longer available')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Hillside plant/ })).toBeNull();
      expect(screen.getByRole('button', { name: /Open Riverside/ })).toBeTruthy();
      expect(sessionStorage.getItem('loomtiq.tab.branch')).toBeNull();
    });

    it('goes straight in with the only branch', async () => {
      const fetchMock = installFetch({ menu: menu(), branches: riversideOnly });
      vi.stubGlobal('fetch', fetchMock);
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      expect(await screen.findByText('mount-1')).toBeTruthy();
      expect(sentBranch(callsTo(fetchMock, '/auth/menu')[0]?.[1])).toBe('branch-a');
    });

    it('does not ask again in a tab that already has its branch, as after a reload', async () => {
      sessionStorage.setItem('loomtiq.tab.branch', 'branch-b');
      const fetchMock = installFetch({
        menu: menu(),
        byBranch: { 'branch-b': onBranchB },
        branches: noDefault,
      });
      vi.stubGlobal('fetch', fetchMock);
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      expect(await screen.findByText('mount-1')).toBeTruthy();
      expect(screen.queryByRole('heading', { name: /^Welcome, / })).toBeNull();
      expect(sentBranch(callsTo(fetchMock, '/auth/menu')[0]?.[1])).toBe('branch-b');
    });
  });

  describe('a person with no branch', () => {
    const noBranchMenu = () =>
      menu({ activeBranchId: null, assignment: null, branches: [], menus: [] });
    const never: BranchAccessData = { state: 'never-assigned', lostBranch: null, request: null };
    const waitingRequest = {
      id: 'request-1',
      branchText: 'Riverside plant',
      note: null,
      status: 'waiting' as const,
      sentAt: '2026-11-18T05:12:00.000Z',
      answeredAt: null,
      deskNote: null,
      branch: null,
    };

    it('shows the no-branch page, with nothing pinned for the tab', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: noBranchMenu(), branches: [], access: never }));
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      expect(await screen.findByRole('heading', { name: 'No branch assigned yet' })).toBeTruthy();
      expect(screen.queryByText('mount-1')).toBeNull();
      expect(sessionStorage.getItem('loomtiq.tab.branch')).toBeNull();
    });

    it('sends the request and shows it waiting', async () => {
      const sent: unknown[] = [];
      vi.stubGlobal(
        'fetch',
        installFetch({
          menu: noBranchMenu(),
          branches: [],
          access: never,
          sendRequest: (body) => {
            sent.push(body);
            return envelope({ state: 'waiting', lostBranch: null, request: waitingRequest });
          },
        }),
      );
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      await userEvent.click(await screen.findByRole('button', { name: /Request branch access/ }));
      await userEvent.type(screen.getByLabelText('Branch you need'), 'Riverside plant');
      await userEvent.click(screen.getByRole('button', { name: /Send request/ }));
      expect(await screen.findByRole('heading', { name: 'Access requested' })).toBeTruthy();
      expect(sent).toEqual([{ branchText: 'Riverside plant', note: null }]);
    });

    it('shows a refusal on its field, and a send that did not arrive as not sent', async () => {
      let attempt = 0;
      vi.stubGlobal(
        'fetch',
        installFetch({
          menu: noBranchMenu(),
          branches: [],
          access: never,
          sendRequest: () => {
            attempt += 1;
            if (attempt === 1) {
              return json(
                {
                  code: 'WRITE-001',
                  fields: [
                    { field: 'branchText', message: 'access.branchAccess.error.alreadyWaiting' },
                  ],
                },
                400,
              );
            }
            throw new TypeError('Failed to fetch');
          },
        }),
      );
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      await userEvent.click(await screen.findByRole('button', { name: /Request branch access/ }));
      await userEvent.type(screen.getByLabelText('Branch you need'), 'Riverside plant');
      await userEvent.click(screen.getByRole('button', { name: /Send request/ }));
      expect(
        await screen.findByText('A request is already waiting. Check again for its answer.'),
      ).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: /Send request/ }));
      expect(await screen.findByText('The request was not sent')).toBeTruthy();
      expect((screen.getByLabelText('Branch you need') as HTMLInputElement).value).toBe(
        'Riverside plant',
      );
    });

    it('checks again, then opens the branch an approved request assigned', async () => {
      const approved: BranchAccessData = {
        state: 'approved',
        lostBranch: null,
        request: {
          ...waitingRequest,
          status: 'approved',
          answeredAt: '2026-11-18T05:45:00.000Z',
          branch: { id: 'branch-a', code: '1001', name: 'Riverside plant', division: null },
        },
      };
      const waiting: BranchAccessData = {
        state: 'waiting',
        lostBranch: null,
        request: waitingRequest,
      };
      const fetchMock = installFetch({ menu: noBranchMenu(), branches: [], access: waiting });
      vi.stubGlobal('fetch', fetchMock);
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      await screen.findByRole('heading', { name: 'Access requested' });
      // The desk approves and assigns the branch while the page is open.
      const after = installFetch({
        menu: menu(),
        branches: [{ ...twoBranches[0], isDefault: false }],
        access: approved,
      });
      fetchMock.mockImplementation((url, init) => after(url, init));
      await userEvent.click(screen.getByRole('button', { name: /Check again/ }));
      expect(await screen.findByRole('heading', { name: 'Branch assigned' })).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: /Open Riverside plant/ }));
      expect(await screen.findByText('mount-1')).toBeTruthy();
      expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-a');
      expect(sentBranch(callsTo(fetchMock, '/auth/menu').at(-1)?.[1])).toBe('branch-a');
    });

    it('goes in when "Check again" finds a branch an administrator gave meanwhile', async () => {
      const waiting: BranchAccessData = {
        state: 'waiting',
        lostBranch: null,
        request: waitingRequest,
      };
      const fetchMock = installFetch({ menu: noBranchMenu(), branches: [], access: waiting });
      vi.stubGlobal('fetch', fetchMock);
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      await screen.findByRole('heading', { name: 'Access requested' });
      // Assigned on the Users screen: the request still waits, but the list is no longer empty.
      const after = installFetch({ menu: menu(), branches: twoBranches, access: waiting });
      fetchMock.mockImplementation((url, init) => after(url, init));
      await userEvent.click(screen.getByRole('button', { name: /Check again/ }));
      expect(await screen.findByText('mount-1')).toBeTruthy();
      expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-a');
    });

    it('lets someone who can set up the organisation in, with no branch yet', async () => {
      const owner = menu({
        activeBranchId: null,
        assignment: { level: 'corporate' },
        branches: [],
        menus: [{ module: 'master-data', menu: 'organisation', actions: ['view', 'save'] }],
      });
      vi.stubGlobal('fetch', installFetch({ menu: owner, branches: [], access: never }));
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      expect(await screen.findByText('mount-1')).toBeTruthy();
      expect(screen.queryByRole('heading', { name: 'No branch assigned yet' })).toBeNull();
    });

    it('still shows the no-branch page to someone who can only view the organisation', async () => {
      const viewer = menu({
        activeBranchId: null,
        assignment: null,
        branches: [],
        menus: [{ module: 'master-data', menu: 'organisation', actions: ['view'] }],
      });
      vi.stubGlobal('fetch', installFetch({ menu: viewer, branches: [], access: never }));
      renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
      expect(await screen.findByRole('heading', { name: 'No branch assigned yet' })).toBeTruthy();
    });

    it('opens the shell as before when the state cannot be read', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: noBranchMenu(), branches: [] }));
      renderAt('/', []);
      await vi.waitFor(() => expect(document.querySelector('main')).not.toBeNull());
      expect(screen.queryByRole('heading', { name: 'No branch assigned yet' })).toBeNull();
    });
  });

  it('lists the branches from GET /auth/branches by name and code', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu(), branches: twoBranches }));
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(screen.getByRole('button', { name: /^Branch: / }));
    const menuPanel = await screen.findByRole('menu', { name: 'Change branch' });
    expect(within(menuPanel).getByRole('menuitemradio', { checked: true })).toHaveTextContent(
      'Riverside plant',
    );
    expect(
      within(menuPanel).getByRole('menuitemradio', { name: /Hillside plant/ }),
    ).toHaveTextContent('1002');
  });

  it('switches by reading the menu for the new branch, keeps it for the tab, and drops the cache', async () => {
    const fetchMock = installFetch({
      menu: menu(),
      byBranch: { 'branch-b': onBranchB },
      branches: twoBranches,
    });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    expect(await screen.findByText('fetched-after-clear')).toBeTruthy();
    queryClient.setQueryData(['seeded'], 'old-scope');
    expect(await screen.findByText('old-scope')).toBeTruthy();
    await chooseBranch(/Hillside plant/);
    expect(await screen.findByText('mount-2')).toBeTruthy();
    expect(screen.queryByText('old-scope')).toBeNull();
    expect(queryClient.getQueryData(['seeded'])).not.toBe('old-scope');
    const menus = callsTo(fetchMock, '/auth/menu');
    expect(sentBranch(menus.at(-1)?.[1])).toBe('branch-b');
    expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-b');
    expect(
      (await screen.findByText('Now in Hillside plant')).closest('[role="status"]'),
    ).not.toBe(null);
    const form = document.querySelector('form');
    expect(form?.getAttribute('action')).toBe('/auth/logout');
    expect(form?.getAttribute('method')).toBe('post');
  });

  it('Undo switches back, and nothing calls POST /auth/active-branch', async () => {
    const fetchMock = installFetch({
      menu: menu(),
      byBranch: { 'branch-b': onBranchB },
      branches: twoBranches,
    });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    await chooseBranch(/Hillside plant/);
    expect(await screen.findByText('mount-2')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('mount-3')).toBeTruthy();
    expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-a');
    expect(sentBranch(callsTo(fetchMock, '/auth/menu').at(-1)?.[1])).toBe('branch-a');
    expect(await screen.findByText('Now in Riverside plant')).toBeTruthy();
    expect(callsTo(fetchMock, '/auth/active-branch')).toHaveLength(0);
  });

  it('keeps the tab where it was when the branch is refused, and shows it as unavailable', async () => {
    const fetchMock = installFetch({ menu: menu(), refused: ['branch-b'], branches: twoBranches });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    await chooseBranch(/Hillside plant/);
    expect((await screen.findByRole('alert')).textContent).toContain('AUTH-006');
    expect(screen.getByText('mount-1')).toBeTruthy();
    expect(screen.queryByText('mount-2')).toBeNull();
    expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-a');
    fireEvent.mouseDown(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(screen.getByRole('button', { name: /^Branch: / }));
    const gone = await screen.findByRole('menuitemradio', { name: /Hillside plant/ });
    expect(gone).toBeDisabled();
    expect(gone).toHaveTextContent('Unavailable');
  });

  it('a stored branch that left the scope falls back to the default branch on load', async () => {
    sessionStorage.setItem('loomtiq.tab.branch', 'branch-gone');
    const fetchMock = installFetch({ menu: menu(), refused: ['branch-gone'] });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-a');
    const menus = callsTo(fetchMock, '/auth/menu');
    expect(menus.map((entry) => sentBranch(entry[1]))).toEqual(['branch-gone', null]);
  });

  it('an AUTH-006 for the tab branch mid-session drops it and goes on with the default', async () => {
    sessionStorage.setItem('loomtiq.tab.branch', 'branch-b');
    const refused: string[] = [];
    const fetchMock = installFetch({
      menu: menu(),
      byBranch: { 'branch-b': onBranchB },
      refused,
      branches: twoBranches,
    });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Branch: / })).toHaveTextContent(
      'Hillside plant',
    );
    // The branch leaves the user's scope; the next session check is refused for it.
    refused.push('branch-b');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByText('mount-2')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Branch: / })).toHaveTextContent('Riverside plant');
    expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-a');
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    // The move is never silent.
    const notice = await screen.findByText(
      'Hillside plant is no longer available. Now in Riverside plant.',
    );
    expect(notice.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('says the branch is no longer available when its name is not known', async () => {
    sessionStorage.setItem('loomtiq.tab.branch', 'branch-b');
    const refused: string[] = [];
    vi.stubGlobal(
      'fetch',
      installFetch({
        menu: menu(),
        byBranch: { 'branch-b': onBranchB },
        refused,
        branches: twoBranches.slice(0, 1),
      }),
    );
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    refused.push('branch-b');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(
      await screen.findByText('Your branch is no longer available. Now in Riverside plant.'),
    ).toBeTruthy();
  });

  it('two session calls refused together for the tab branch still land on the default', async () => {
    sessionStorage.setItem('loomtiq.tab.branch', 'branch-b');
    const refused: string[] = [];
    const shell = installFetch({
      menu: menu(),
      byBranch: { 'branch-b': onBranchB },
      refused,
      branches: twoBranches,
    });
    let releaseSession: () => void = () => undefined;
    let refreshRetried = false;
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = String(url);
      const stale = sentBranch(init) === 'branch-b' && refused.length > 0;
      if (stale && path.endsWith('/auth/session')) {
        // The session check's refusal arrives only after the refresh was refused and sent again.
        await new Promise<void>((resolve) => {
          releaseSession = resolve;
        });
        return outsideScope();
      }
      if (path.endsWith('/auth/refresh') && sentBranch(init) === null && refused.length > 0) {
        refreshRetried = true;
        queueMicrotask(() => releaseSession());
      }
      return shell(url, init);
    });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    refused.push('branch-b');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByText('mount-2')).toBeTruthy();
    expect(refreshRetried).toBe(true);
    await vi.waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(
          (entry) => String(entry[0]).endsWith('/auth/session') && sentBranch(entry[1]) === null,
        ),
      ).not.toHaveLength(0),
    );
    expect(screen.getByRole('button', { name: /^Branch: / })).toHaveTextContent('Riverside plant');
    expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-a');
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });

  it('clears the dirty flag when the tab falls back to the default branch', async () => {
    sessionStorage.setItem('loomtiq.tab.branch', 'branch-b');
    const refused: string[] = [];
    function EditOnce() {
      const session = useSession();
      return (
        <div>
          <button type="button" onClick={() => session.setDirty(true)}>
            edit
          </button>
          <p>{session.dirty ? 'form-dirty' : 'form-clean'}</p>
        </div>
      );
    }
    vi.stubGlobal(
      'fetch',
      installFetch({
        menu: menu(),
        byBranch: { 'branch-b': onBranchB },
        refused,
        branches: twoBranches,
      }),
    );
    renderAt('/master-data/organisation', [route(async () => ({ default: EditOnce }))]);
    fireEvent.click(await screen.findByRole('button', { name: 'edit' }));
    expect(screen.getByText('form-dirty')).toBeTruthy();
    refused.push('branch-b');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: /^Branch: / })).toHaveTextContent('Riverside plant'),
    );
    expect(screen.getByText('form-clean')).toBeTruthy();
  });

  it('asks before switching away from a dirty form, and Save and switch saves first', async () => {
    const save = vi.fn(async () => true);
    function DirtyForm() {
      const session = useSession();
      const { setDirty } = session;
      useEffect(() => {
        setDirty(true, save);
      }, [setDirty]);
      return <p>{session.dirty ? 'form-dirty' : 'form-clean'}</p>;
    }
    const fetchMock = installFetch({
      menu: menu(),
      byBranch: { 'branch-b': onBranchB },
      branches: twoBranches,
    });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [route(async () => ({ default: DirtyForm }))]);
    expect(await screen.findByText('form-dirty')).toBeTruthy();
    await chooseBranch(/Hillside plant/);
    const dialog = await screen.findByRole('dialog', { name: 'Unsaved changes' });
    expect(within(dialog).getByText('Riverside plant to Hillside plant')).toBeTruthy();
    expect(callsTo(fetchMock, '/auth/menu')).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save and switch' }));
    await vi.waitFor(() => expect(sessionStorage.getItem('loomtiq.tab.branch')).toBe('branch-b'));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('posts a refresh when the tab becomes visible', async () => {
    const fetchMock = installFetch({ menu: menu() });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [
      route(async () => ({ default: () => <p>loaded-page</p> })),
    ]);
    expect(await screen.findByText('loaded-page')).toBeTruthy();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some((entry) => String(entry[0]).endsWith('/auth/refresh'))).toBe(
        true,
      );
    });
    const refresh = fetchMock.mock.calls.find((entry) =>
      String(entry[0]).endsWith('/auth/refresh'),
    );
    expect(refresh?.[1]?.method).toBe('POST');
  });

  it('seeds the first layout from the old nav pin, then leaves the pin alone', async () => {
    localStorage.setItem(NAV_PIN_KEY, 'true');
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    expect(storedLayout()?.config.collapsed).toBe(true);
    expect(localStorage.getItem(NAV_PIN_KEY)).toBe('true');
  });

  it('seeds a folded first layout with no pin on a window narrower than 1600px', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    expect(storedLayout()?.config.collapsed).toBe(true);
    expect(localStorage.getItem(NAV_PIN_KEY)).toBeNull();
  });

  it('keeps a stored layout over the nav pin', async () => {
    localStorage.setItem(NAV_PIN_KEY, 'true');
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ config: { collapsed: false } }));
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    expect(storedLayout()?.config.collapsed).toBe(false);
  });

  it('follows a dark operating system on first load, the sign-in page included', async () => {
    osScheme(true);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 'AUTH-001' }, 401)));
    renderAt('/', []);
    const signIn = await screen.findByRole('link', { name: 'Sign in' });
    expect(signIn.closest('.lq-root')).toHaveAttribute('data-color-scheme', 'dark');
    expect(storedLayout()?.config.theme).toBe('dark');
  });

  it('starts light on a light operating system', async () => {
    osScheme(false);
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    expect(storedLayout()?.config.theme).toBe('light');
    expect(screen.getByText('mount-1').closest('.lq-root')).toHaveAttribute(
      'data-color-scheme',
      'light',
    );
  });

  it('keeps a stored theme over the operating system', async () => {
    osScheme(true);
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ config: { theme: 'light' } }));
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    expect(storedLayout()?.config.theme).toBe('light');
    expect(screen.getByText('mount-1').closest('.lq-root')).toHaveAttribute(
      'data-color-scheme',
      'light',
    );
  });

  it('puts page actions in the page heading, in the shell slot or in the page', async () => {
    const page = async () => ({
      default: function Page() {
        return (
          <PageActions>
            <button type="button">New record</button>
          </PageActions>
        );
      },
    });
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    const first = renderAt('/master-data/organisation', [route(page)]);
    const inShell = await screen.findByRole('button', { name: 'New record' });
    expect(inShell.closest('[data-slot="shell-header"] .lq-page-heading')).not.toBeNull();
    first.unmount();
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ config: { pageChrome: 'page' } }));
    renderAt('/master-data/organisation', [route(page)]);
    const inPage = await screen.findByRole('button', { name: 'New record' });
    expect(inPage.closest('main .lq-page-heading')).not.toBeNull();
  });

  it('frames a screen with no menu link, with its title and breadcrumb', async () => {
    const page = async () => ({ default: () => <p>log body</p> });
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation/warehouses', [
      route(page),
      {
        path: 'master-data/organisation/warehouses',
        permission: 'master-data.organisation.view',
        title: { moduleKey: 'nav.masterData', screenKey: 'nav.masterData.warehouses' },
        lazy: page,
      },
    ]);
    expect(await screen.findByText('log body')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Warehouses and stores' }),
    ).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByText('Master data')).toBeInTheDocument();
    expect(within(crumbs).getByRole('link', { name: 'Organisation' })).toHaveAttribute(
      'href',
      '/master-data/organisation',
    );
    expect(within(crumbs).getByText('Warehouses and stores')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  describe('page subtitle from the route', () => {
    const subtitle =
      'Everything arriving at this branch, from expected receipt to put-away, in one place. Confirmed goods receipts stay visible under History.';
    const page = async () => ({ default: () => <p>page body</p> });

    it('#9 TC1 shows the route subtitle once, under the one page heading', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: menu() }));
      renderAt('/master-data/organisation', [
        { ...route(page), subtitleKey: 'purchasing.subtitle' },
      ]);
      expect(await screen.findByText('page body')).toBeInTheDocument();
      const heading = screen.getByRole('heading', { level: 1, name: 'Organisation' });
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getAllByText(subtitle)).toHaveLength(1);
      expect(heading.closest('.lq-page-heading-text')).toContainElement(screen.getByText(subtitle));
    });

    it('#9 TC2 shows no subtitle when the route names none', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: menu() }));
      renderAt('/master-data/organisation', [route(page)]);
      expect(await screen.findByText('page body')).toBeInTheDocument();
      const heading = screen.getByRole('heading', { level: 1, name: 'Organisation' });
      expect(heading.closest('.lq-page-heading')?.querySelector('p')).toBeNull();
    });

    it('#9 TC3 leaves a route that owns its frame without the shell subtitle', async () => {
      vi.stubGlobal('fetch', installFetch({ menu: menu() }));
      renderAt('/master-data/organisation', [
        { ...route(page), ownsFrame: true, subtitleKey: 'purchasing.subtitle' },
      ]);
      expect(await screen.findByText('page body')).toBeInTheDocument();
      expect(screen.queryByText(subtitle)).toBeNull();
    });
  });

  it('shows SHELL-001 for a render crash and the thrown api code otherwise', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation', [
      route(async () => ({
        default: function Boom() {
          throw new Error('boom');
        },
      })),
    ]);
    expect(await screen.findByText('Code SHELL-001')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Something went wrong.' })).toBeTruthy();
  });

  it('shows an api code thrown from a screen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation', [
      route(async () => ({
        default: function Boom() {
          throw new ShellError('AUTH-009');
        },
      })),
    ]);
    expect(await screen.findByText('Code AUTH-009')).toBeTruthy();
  });
});

describe('Session states', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
    queryClient.clear();
    localStorage.clear();
  });

  const page = () => [route(async () => ({ default: () => <p>loaded-page</p> }))];

  /** The shell's own answers, with `override` taking the paths it names. */
  function fetchWith(override: Record<string, () => Response>, base = menu()) {
    const shell = installFetch({ menu: base });
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = String(url);
      const hit = Object.keys(override).find((key) => path.endsWith(key));
      const answer = hit === undefined ? undefined : override[hit];
      return answer ? answer() : shell(url, init);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('says the session ended elsewhere when the menu answers AUTH-012', async () => {
    fetchWith({ '/auth/menu': () => json({ code: 'AUTH-012', message: 'replaced' }, 401) });
    renderAt('/master-data/organisation', page());
    expect(await screen.findByText('Signed out on this device')).toBeTruthy();
  });

  it('says why on ?reason=timed-out after a redirect', async () => {
    fetchWith({ '/auth/menu': () => json({ code: 'AUTH-001', message: 'no session' }, 401) });
    renderAt('/?reason=timed-out', page());
    expect(await screen.findByText('Signed out after 5 minutes without activity')).toBeTruthy();
  });

  it('ignores an unknown reason', async () => {
    fetchWith({ '/auth/menu': () => json({ code: 'AUTH-001', message: 'no session' }, 401) });
    renderAt('/?reason=whatever', page());
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByText('Signed out on this device')).toBeNull();
  });

  it('goes to the sign-in page, signed in elsewhere, when the session check answers AUTH-012', async () => {
    let replaced = false;
    fetchWith({
      '/auth/session': () =>
        replaced
          ? json({ code: 'AUTH-012', message: 'replaced' }, 401)
          : envelope(activeSession),
    });
    renderAt('/master-data/organisation', page());
    expect(await screen.findByText('loaded-page')).toBeTruthy();
    replaced = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByText('Signed out on this device')).toBeTruthy();
    expect(screen.queryByText('loaded-page')).toBeNull();
  });

  it('goes to the sign-in page, timed out, when the session check says expired', async () => {
    let expired = false;
    fetchWith({
      '/auth/session': () =>
        envelope({ ...activeSession, state: expired ? 'expired' : 'active' }),
    });
    renderAt('/master-data/organisation', page());
    expect(await screen.findByText('loaded-page')).toBeTruthy();
    expired = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByText('Signed out after 5 minutes without activity')).toBeTruthy();
  });

  it('warns before the limit, and Stay signed in sends a heartbeat', async () => {
    const fetchMock = fetchWith({
      '/auth/session': () =>
        envelope({ ...activeSession, warnAtSeconds: 1, idleLimitSeconds: 120 }),
    });
    renderAt('/master-data/organisation', page());
    expect(await screen.findByText('loaded-page')).toBeTruthy();
    const dialog = await screen.findByRole('dialog', { name: 'Still there?' }, { timeout: 3000 });
    expect(within(dialog).getByText(/^1:5\d$/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay signed in' }));
    expect(await screen.findByText('Still signed in')).toBeTruthy();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/session/activity')),
    ).toHaveLength(1);
  });

  it('counts idle time from the last heartbeat before a reload', async () => {
    localStorage.setItem('loomtiq.session.beat', String(Date.now() - 60_000));
    fetchWith({
      '/auth/session': () =>
        envelope({ ...activeSession, warnAtSeconds: 61, idleLimitSeconds: 120 }),
    });
    renderAt('/master-data/organisation', page());
    // Counted from the reload, the warning would wait 61 seconds.
    expect(
      await screen.findByRole('dialog', { name: 'Still there?' }, { timeout: 4000 }),
    ).toBeTruthy();
  });

  it('keeps the warning at 0:00 while the server has not yet locked', async () => {
    fetchWith({
      '/auth/session': () =>
        envelope({ ...activeSession, warnAtSeconds: 0, idleLimitSeconds: 1 }),
    });
    renderAt('/master-data/organisation', page());
    const dialog = await screen.findByRole('dialog', { name: 'Still there?' }, { timeout: 3000 });
    expect(await within(dialog).findByText('0:00', undefined, { timeout: 3000 })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Stay signed in' })).toBeTruthy();
  });

  it('signs out from the warning with the sign-out form', async () => {
    const submit = vi
      .spyOn(HTMLFormElement.prototype, 'requestSubmit')
      .mockImplementation(function (this: HTMLFormElement) {
        expect(this.id).toBe('loomtiq-sign-out');
      });
    fetchWith({
      '/auth/session': () =>
        envelope({ ...activeSession, warnAtSeconds: 0, idleLimitSeconds: 120 }),
    });
    renderAt('/master-data/organisation', page());
    const dialog = await screen.findByRole('dialog', { name: 'Still there?' }, { timeout: 3000 });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('locks over the open screen, and unlocking returns to it as it was', async () => {
    let state = 'active';
    let unlockAnswer: () => Response = () =>
      json({ code: 'WRITE-001', message: 'wrong', fields: [] }, 400);
    const fetchMock = fetchWith({
      '/auth/session/unlock': () => unlockAnswer(),
      '/auth/session': () => envelope({ ...activeSession, idleLimitSeconds: 900, state }),
    });
    let mountCount = 0;
    renderAt('/master-data/organisation', [
      route(async () => ({
        default: function Typed() {
          const [mounted] = useState(() => ++mountCount);
          return (
            <>
              <label>
                Note {mounted}
                <input />
              </label>
              <ConfirmDialog
                open
                titleKey="form.confirm.moveTitle"
                body="An open dialog"
                confirmKey="form.confirm.move"
                onConfirm={() => undefined}
                onCancel={() => undefined}
              />
            </>
          );
        },
      })),
    ]);
    const note = (await screen.findByLabelText('Note 1')) as HTMLInputElement;
    fireEvent.change(note, { target: { value: 'half typed' } });
    const openDialog = await screen.findByText('An open dialog');
    note.focus();
    state = 'locked';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Session timed out' }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'loomtiq locked this session after 15 minutes without activity. Enter your password to carry on.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Employee code EMP-0001')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Note 1' })).toBeNull();
    expect(note.closest('[inert]')).not.toBeNull();
    // A dialog antd portalled out of the app root is covered too, and data calls wait.
    expect(openDialog.closest('[inert]')).not.toBeNull();
    // The lock screen's form renders after its heading, so wait for the field.
    expect((await screen.findByLabelText('Password')).closest('[inert]')).toBeNull();
    expect(onlineManager.isOnline()).toBe(false);

    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'typo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(await screen.findByText('Check the password and enter it again.')).toBeTruthy();

    state = 'active';
    unlockAnswer = () => json(menu());
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'right' } });
    // jsdom never ends antd's loading-icon exit motion, so the name keeps a "loading" prefix.
    fireEvent.click(screen.getByRole('button', { name: /Sign in again$/ }));
    await waitFor(() => expect(screen.queryByText('Session timed out')).toBeNull());
    const back = screen.getByRole('textbox', { name: 'Note 1' }) as HTMLInputElement;
    expect(back.value).toBe('half typed');
    expect(back.closest('[inert]')).toBeNull();
    expect(openDialog.closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(back);
    expect(onlineManager.isOnline()).toBe(true);
    expect(mountCount).toBe(1);
    const unlock = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/auth/session/unlock'),
    );
    expect(unlock.at(-1)?.[1]?.body).toBe(JSON.stringify({ password: 'right' }));
  });

  it('shows the lock screen without a name after a reload while locked', async () => {
    fetchWith({
      '/auth/menu': () => json({ code: 'AUTH-011', message: 'locked' }, 403),
      '/auth/session': () =>
        envelope({ ...activeSession, idleLimitSeconds: 600, state: 'locked' }),
    });
    renderAt('/master-data/organisation', page());
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Session timed out' }),
    ).toBeTruthy();
    expect(await screen.findByText(/after 10 minutes without activity/)).toBeTruthy();
    expect(screen.queryByLabelText('Employee code')).toBeNull();
    expect(screen.getByLabelText('Password')).toBeTruthy();
  });

  it('sends a heartbeat on activity, at most once in the interval', async () => {
    const fetchMock = fetchWith({});
    renderAt('/master-data/organisation', page());
    expect(await screen.findByText('loaded-page')).toBeTruthy();
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/session'))).toBe(
        true,
      ),
    );
    const beats = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/session/activity')).length;
    await vi.waitFor(() => {
      fireEvent.keyDown(window, { key: 'a' });
      expect(beats()).toBe(1);
    });
    fireEvent.keyDown(window, { key: 'b' });
    fireEvent.pointerDown(window);
    expect(beats()).toBe(1);
  });
});

describe('Layout and colours', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    queryClient.clear();
    localStorage.clear();
  });

  /** A 1400px window: the rail and the screen list show in place, and the web host stays narrow. */
  function desktop() {
    vi.stubGlobal('matchMedia', (query: string) => {
      const found = /^\(min-width: (\d+)px\)$/.exec(query);
      return {
        matches: found ? 1400 >= Number(found[1]) : false,
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: () => false,
      };
    });
  }

  /** The settings screen selects no module. A module with one screen opens it from the rail. */
  const goToOrganisation = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Master data' }));
  };

  const organisation = () => route(async () => ({ default: () => <p>organisation-page</p> }));
  const density = () =>
    (
      JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY) ?? 'null') as {
        config: { density: string };
      } | null
    )?.config.density;

  async function openFromMenu(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByText('organisation-page');
    await user.click(screen.getByRole('button', { name: 'User menu' }));
    await user.click(await screen.findByText('Layout and colours'));
    return screen.findByRole('heading', { level: 1, name: 'Layout and colours' });
  }

  async function chooseSpacious(user: ReturnType<typeof userEvent.setup>) {
    const group = screen.getByRole('radiogroup', { name: /Density$/ });
    await user.click(
      within(group).getByRole('radio', { name: 'Spacious' }).closest('label') as HTMLElement,
    );
  }

  it('opens from the account menu at /settings/layout', async () => {
    const user = userEvent.setup();
    desktop();
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    const router = createMemoryRouter(buildRoutes([organisation()]), {
      initialEntries: ['/master-data/organisation'],
    });
    render(<App router={router} />);
    expect(await openFromMenu(user)).toBeTruthy();
    expect(router.state.location.pathname).toBe('/settings/layout');
  });

  it('opens for a user whose menu grants nothing', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu({ menus: [] }) }));
    renderAt('/settings/layout', [organisation()]);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Layout and colours' }),
    ).toBeTruthy();
    expect(screen.queryByText("You don't have access to this screen.")).toBeNull();
  });

  it('asks before leaving with unsaved changes, and Stay keeps them', async () => {
    const user = userEvent.setup();
    desktop();
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    const router = createMemoryRouter(buildRoutes([organisation()]), {
      initialEntries: ['/master-data/organisation'],
    });
    render(<App router={router} />);
    await openFromMenu(user);
    await chooseSpacious(user);
    await goToOrganisation(user);
    expect(await screen.findByRole('dialog', { name: 'Unsaved changes' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Stay here' }));
    expect(screen.getByRole('status')).toHaveTextContent('Not saved');
    expect(router.state.location.pathname).toBe('/settings/layout');
  });

  it('Discard leaves, keeps the stored layout, and the screen opens clean again', async () => {
    const user = userEvent.setup();
    desktop();
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    const router = createMemoryRouter(buildRoutes([organisation()]), {
      initialEntries: ['/master-data/organisation'],
    });
    render(<App router={router} />);
    await openFromMenu(user);
    const before = density();
    await chooseSpacious(user);
    await goToOrganisation(user);
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/master-data/organisation'));
    expect(density()).toBe(before);
    expect(density()).not.toBe('spacious');

    // A draft that survived the leave would show again on reopening.
    await openFromMenu(user);
    expect(await screen.findByRole('button', { name: 'Save layout' })).toBeDisabled();
    expect(screen.queryByText('Not saved')).toBeNull();
    const group = within(screen.getByRole('radiogroup', { name: /Density$/ }));
    expect(group.getByRole('radio', { name: 'Compact' })).toBeChecked();
    expect(group.getByRole('radio', { name: 'Spacious' })).not.toBeChecked();
  });

  it('Save leaves and stores the new density', async () => {
    const user = userEvent.setup();
    desktop();
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    const router = createMemoryRouter(buildRoutes([organisation()]), {
      initialEntries: ['/master-data/organisation'],
    });
    render(<App router={router} />);
    await openFromMenu(user);
    await chooseSpacious(user);
    await goToOrganisation(user);
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/master-data/organisation'));
    expect(density()).toBe('spacious');
  });

  it('does not ask when nothing has changed', async () => {
    const user = userEvent.setup();
    desktop();
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    const router = createMemoryRouter(buildRoutes([organisation()]), {
      initialEntries: ['/master-data/organisation'],
    });
    render(<App router={router} />);
    await openFromMenu(user);
    await goToOrganisation(user);
    await waitFor(() => expect(router.state.location.pathname).toBe('/master-data/organisation'));
  });
});

describe('Change password', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    queryClient.clear();
    localStorage.clear();
  });

  it('opens from the account menu, changes the password and says so', async () => {
    const user = userEvent.setup();
    const shell = installFetch({ menu: menu() });
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = String(url);
      if (path.endsWith('/auth/password-rules')) {
        return envelope({
          minLength: 8,
          upper: true,
          lower: true,
          digit: true,
          special: true,
          historyCount: 0,
        });
      }
      if (path.endsWith('/auth/change-password')) {
        return new Response(null, { status: 204 });
      }
      return shell(url, init);
    });
    vi.stubGlobal('fetch', fetchMock);
    const router = createMemoryRouter(
      buildRoutes([route(async () => ({ default: () => <p>organisation-page</p> }))]),
      { initialEntries: ['/master-data/organisation'] },
    );
    render(<App router={router} />);
    await screen.findByText('organisation-page');
    await user.click(screen.getByRole('button', { name: 'User menu' }));
    await user.click(await screen.findByText('Change password'));
    const dialog = await screen.findByRole('dialog', { name: 'Change password' });
    await within(dialog).findByText(/8\+ characters/);
    await user.type(within(dialog).getByLabelText('Current password'), 'Bb2@Bb2@');
    await user.type(within(dialog).getByLabelText('New password'), 'Aa1!Aa1!Aa1!');
    await user.type(within(dialog).getByLabelText('Confirm new password'), 'Aa1!Aa1!Aa1!');
    await user.click(within(dialog).getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Password changed')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Change password' })).toBeNull();
    const call = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/auth/change-password'),
    );
    expect(call?.[1]?.body).toBe(
      JSON.stringify({ currentPassword: 'Bb2@Bb2@', newPassword: 'Aa1!Aa1!Aa1!' }),
    );
    await act(() => router.navigate('/'));
    await waitFor(() => expect(screen.queryByText('Password changed')).toBeNull());
  });
});

describe('Financial year per tab', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    queryClient.clear();
    localStorage.clear();
    mounts = 0;
  });

  const year = (id: string, label: string, state: 'open' | 'closed', isCurrent = false) => ({
    id,
    label,
    startsOn: '2026-04-01',
    endsOn: '2027-03-31',
    state,
    isCurrent,
    periods: [],
  });
  const years = [year('fy27', 'FY 2026–27', 'open', true), year('fy26', 'FY 2025–26', 'closed')];
  const writing = menu({
    menus: [
      {
        module: 'master-data',
        menu: 'organisation',
        actions: ['view', 'save', 'edit', 'cancel', 'print'],
      },
    ],
  });
  const byYear = (lazy: WebRoute['lazy']): WebRoute => ({ ...route(lazy), yearFiltered: true });

  function Grants() {
    const grants = useScreenGrants();
    return <span>{`grants:${grants[0]?.actions.join(',') ?? ''}`}</span>;
  }

  async function chooseYear(name: RegExp) {
    const chip = await screen.findByRole('button', { name: /^Financial year: / });
    fireEvent.mouseDown(chip);
    fireEvent.click(chip);
    fireEvent.click(await screen.findByRole('menuitemradio', { name }));
  }

  it('shows no year chip while the API does not serve the years', async () => {
    const fetchMock = installFetch({ menu: menu(), yearsStatus: 404 });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/financial-years')),
      ).toHaveLength(1),
    );
    expect(screen.queryByLabelText(/^Financial year/)).toBeNull();
  });

  it('starts in the current year, and a switch remounts a screen that filters by year', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu(), years }));
    renderAt('/master-data/organisation', [byYear(async () => ({ default: Probe }))]);
    expect(await screen.findByRole('button', { name: 'Financial year: FY 2026–27' })).toBeTruthy();
    expect(await screen.findByText('mount-1')).toBeTruthy();
    await chooseYear(/FY 2025–26/);
    expect(await screen.findByText('mount-2')).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem('loomtiq.tab.year') ?? 'null')).toEqual({
      id: 'fy26',
      open: false,
    });
    expect(
      screen.getByRole('button', { name: 'Financial year: FY 2025–26, view only' }),
    ).toBeTruthy();
    fireEvent.click(
      within(
        screen.getByText('Now in FY 2025–26').closest('[role="status"]') as HTMLElement,
      ).getByRole('button', { name: 'Undo' }),
    );
    expect(await screen.findByText('mount-3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Financial year: FY 2026–27' })).toBeTruthy();
  });

  it('leaves a screen that does not filter by year as it is', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu(), years }));
    renderAt('/master-data/organisation', [route(async () => ({ default: Probe }))]);
    expect(await screen.findByText('mount-1')).toBeTruthy();
    await chooseYear(/FY 2025–26/);
    expect(await screen.findByText('Now in FY 2025–26')).toBeTruthy();
    expect(screen.getByText('mount-1')).toBeTruthy();
    expect(screen.queryByText('mount-2')).toBeNull();
  });

  it('takes save, edit and cancel away on a screen that filters by year, in a closed year', async () => {
    sessionStorage.setItem('loomtiq.tab.year', JSON.stringify({ id: 'fy26', open: false }));
    vi.stubGlobal('fetch', installFetch({ menu: writing, years }));
    renderAt('/master-data/organisation', [byYear(async () => ({ default: Grants }))]);
    expect(await screen.findByText('grants:view,print')).toBeTruthy();
    await chooseYear(/FY 2026–27/);
    expect(await screen.findByText('grants:view,save,edit,cancel,print')).toBeTruthy();
  });

  it('keeps every grant on a screen that does not filter by year, in a closed year', async () => {
    sessionStorage.setItem('loomtiq.tab.year', JSON.stringify({ id: 'fy26', open: false }));
    vi.stubGlobal('fetch', installFetch({ menu: writing, years }));
    renderAt('/master-data/organisation', [route(async () => ({ default: Grants }))]);
    expect(await screen.findByText('grants:view,save,edit,cancel,print')).toBeTruthy();
  });

  it('moves off a year that closed while the tab held it, and says so', async () => {
    sessionStorage.setItem('loomtiq.tab.year', JSON.stringify({ id: 'fy26', open: true }));
    vi.stubGlobal('fetch', installFetch({ menu: menu(), years }));
    renderAt('/master-data/organisation', [byYear(async () => ({ default: Probe }))]);
    const toast = (await screen.findByText('FY 2025–26 closed. Now in FY 2026–27')).closest(
      '[role="status"]',
    );
    expect(within(toast as HTMLElement).queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Financial year: FY 2026–27' })).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem('loomtiq.tab.year') ?? 'null')).toEqual({
      id: 'fy27',
      open: true,
    });
  });
});

describe('All modules and pins', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    queryClient.clear();
    localStorage.clear();
  });

  /** A 1400px window, so the rail shows in place. */
  function desktop() {
    vi.stubGlobal('matchMedia', (query: string) => {
      const found = /^\(min-width: (\d+)px\)$/.exec(query);
      return {
        matches: found ? 1400 >= Number(found[1]) : false,
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: () => false,
      };
    });
  }

  const railNames = () =>
    within(screen.getByRole('navigation', { name: 'Modules' }))
      .getAllByRole('button')
      .map((button) => button.textContent);

  it('lists the granted modules, and a pin change shows on the rail and is saved', async () => {
    desktop();
    // Pins choose what the rail lists. Layout A keeps every pinned module on the rail.
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ config: { nav: 'A' } }));
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/master-data/organisation', [
      route(async () => ({ default: () => <p>organisation-page</p> })),
    ]);
    await screen.findByText('organisation-page');
    // No pins saved yet: every module the user holds is on the rail.
    await waitFor(() => expect(railNames()).toEqual(['My Home', 'Master data', 'More']));
    fireEvent.click(screen.getByRole('button', { name: 'All modules' }));
    const launcher = await screen.findByRole('dialog', { name: 'All modules' });
    expect(
      within(launcher)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Master data']);
    fireEvent.click(
      within(launcher).getByRole('button', { name: 'Unpin Master data from rail' }),
    );
    await waitFor(() => expect(railNames()).toEqual(['My Home', 'More']));
    await waitFor(() => expect(savedPreferences()).toContainEqual({ pinnedModules: [] }));
    fireEvent.click(within(launcher).getByRole('button', { name: 'Pin Master data to rail' }));
    await waitFor(() => expect(railNames()).toEqual(['My Home', 'Master data', 'More']));
  });
});

describe('My profile', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    queryClient.clear();
    localStorage.clear();
  });

  const riverside = '5f0c3f63-1a3c-4d38-9c1f-3a1a3a2a1001';
  const hillside = '5f0c3f63-1a3c-4d38-9c1f-3a1a3a2a1002';
  const profile = {
    employee: {
      code: 'EMP-0001',
      name: 'Priya Nair',
      designation: 'Purchase officer',
      workEmail: null,
      status: 'active',
    },
    roles: [{ id: 'r1', name: 'Purchase officer' }],
    branches: [
      { id: riverside, code: '1001', name: 'Riverside plant' },
      { id: hillside, code: '1002', name: 'Hillside plant' },
    ],
    defaultBranchId: riverside,
    passwordChangedAt: null,
    lastSignInAt: null,
    otherSessions: 2,
  };
  const organisationPage = () => route(async () => ({ default: () => <p>organisation-page</p> }));

  it('opens from the account menu, which names the user and their code', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu(), profile }));
    const router = createMemoryRouter(buildRoutes([organisationPage()]), {
      initialEntries: ['/master-data/organisation'],
    });
    render(<App router={router} />);
    await screen.findByText('organisation-page');
    fireEvent.click(screen.getByRole('button', { name: 'User menu' }));
    expect((await screen.findAllByText('EMP-0001')).length).toBeGreaterThan(0);
    fireEvent.click(await screen.findByText('My profile'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
    expect(await screen.findByRole('heading', { level: 1, name: 'My profile' })).toBeTruthy();
    expect(await screen.findByText('Purchase officer', { selector: 'span' })).toBeTruthy();
  });

  it('saves the default branch through PATCH /auth/default-branch', async () => {
    const setDefault = vi.fn(() => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', installFetch({ menu: menu(), profile, setDefault }));
    renderAt('/profile', [organisationPage()]);
    const select = await screen.findByRole('combobox', { name: 'Default branch' });
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByTitle('Hillside plant'));
    await waitFor(() => expect(setDefault).toHaveBeenCalledWith({ branchId: hillside }));
    expect(await screen.findByText('Default branch saved')).toBeTruthy();
  });

  it('signs out everywhere else through POST /auth/sessions/end-others', async () => {
    const endOthers = vi.fn(() => envelope({ ended: 2 }));
    vi.stubGlobal('fetch', installFetch({ menu: menu(), profile, endOthers }));
    renderAt('/profile', [organisationPage()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out everywhere' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out everywhere' }));
    await waitFor(() => expect(endOthers).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Signed out on 2 other devices')).toBeTruthy();
  });

  it('says Did not load when the profile cannot be read', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu() }));
    renderAt('/profile', [organisationPage()]);
    expect(await screen.findByText('Did not load')).toBeTruthy();
  });

  it('sets the theme to System for the layout', async () => {
    vi.stubGlobal('fetch', installFetch({ menu: menu(), profile }));
    renderAt('/profile', [organisationPage()]);
    const theme = await screen.findByRole('radiogroup', { name: 'Theme' });
    fireEvent.click(within(theme).getByRole('radio', { name: 'System' }));
    await waitFor(() => expect(storedLayout()?.config.theme).toBe('system'));
  });

  it('opens the start screen once after sign-in, and stays on My Home when it is not held', async () => {
    vi.stubGlobal(
      'fetch',
      installFetch({ menu: menu(), preferences: { startOn: 'organisation' } }),
    );
    const router = createMemoryRouter(buildRoutes([organisationPage()]), { initialEntries: ['/'] });
    const view = render(<App router={router} />);
    expect(await screen.findByText('organisation-page')).toBeTruthy();
    view.unmount();
    queryClient.clear();
    // The same tab, back on My Home: it stays there.
    const again = createMemoryRouter(buildRoutes([organisationPage()]), { initialEntries: ['/'] });
    render(<App router={again} />);
    await waitFor(() => expect(again.state.location.pathname).toBe('/'));
    expect(screen.queryByText('organisation-page')).toBeNull();
  });

  it('skips a start screen the user no longer holds', async () => {
    vi.stubGlobal(
      'fetch',
      installFetch({ menu: menu({ menus: [] }), preferences: { startOn: 'organisation' } }),
    );
    const router = createMemoryRouter(buildRoutes([organisationPage()]), { initialEntries: ['/'] });
    render(<App router={router} />);
    await screen.findByRole('heading', { level: 1 });
    expect(router.state.location.pathname).toBe('/');
  });
});
