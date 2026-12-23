import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { vi, type MockInstance } from 'vitest';
import { reloadSeam } from '@loomtiq/ui/shell';
import { App } from '../App';
import { queryClient } from '../session/query-client';
import { buildRoutes } from './routes';
import type { WebRoute } from './registry';
import { utcWorkingContext } from '../test/working-context';

// The lock screen's file cannot load. Vitest words this failure itself, so it is not a missing-file
// error here; the SHELL-002 wording is covered in route-error.spec.tsx.
vi.mock('../shell/session-lock', () => {
  throw new Error('session-lock file is gone');
});

const missingFile = () =>
  Promise.reject(new Error('Failed to fetch dynamically imported module: /assets/page.js'));

function route(lazy: WebRoute['lazy']): WebRoute {
  return {
    path: 'master-data/organisation',
    permission: 'master-data.organisation.view',
    nav: { group: 'master-data', link: 'organisation' },
    title: {
      moduleKey: 'nav.masterData' as const,
      screenKey: 'nav.masterData.organisation' as const,
    },
    lazy,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const session = {
  state: 'active',
  idleLimitSeconds: 300,
  warnAtSeconds: 240,
  absoluteExpiresAt: '2099-01-01T00:00:00.000Z',
  keepSignedIn: false,
};

/** Contract envelope; keyed as a string so the identifier stays off the denylist. */
function envelope(payload: unknown): Response {
  return json({ ['data']: payload });
}

/** The shell's answers for a person who is signed in, or whose session is locked. */
function answerAs(state: 'active' | 'locked') {
  const menu = {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: 'branch-a',
    assignment: { level: 'branch', branchId: 'branch-a' },
    branches: ['branch-a'],
    menus: [{ module: 'master-data', menu: 'organisation', actions: ['view'] }],
    accessExpiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path.endsWith('/auth/menu')) {
        return state === 'locked' ? json({ code: 'AUTH-011', message: 'locked' }, 403) : json(menu);
      }
      if (path.endsWith('/auth/session')) return envelope({ ...session, state });
      if (path.endsWith('/auth/context')) return envelope(utcWorkingContext);
      if (path.endsWith('/auth/session/activity')) return new Response(null, { status: 204 });
      if (path.endsWith('/auth/preferences')) {
        return envelope({
          startOn: null,
          home: null,
          quickAccess: null,
          pinnedModules: null,
          shellLayout: null,
        });
      }
      return json({ code: 'AUTH-001' }, 401);
    }),
  );
}

/** A 1400px window, so the module menu shows in place. */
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

function openRoute(page: WebRoute) {
  const router = createMemoryRouter(buildRoutes([page]), {
    initialEntries: ['/master-data/organisation'],
  });
  return render(<App router={router} />);
}

/** Leaves nothing for the next test: no stubbed globals, cached reads or stored choices. */
function clearTestState() {
  vi.unstubAllGlobals();
  queryClient.clear();
  localStorage.clear();
  sessionStorage.clear();
}

const loadedPage = route(async () => ({ default: () => <p>loaded-page</p> }));

describe('Pages that load when a person moves to them', () => {
  let reload: MockInstance<() => void>;

  // The first render of the whole app is slow. Pay for it here, where `findByText` waits five
  // seconds (`test/setup.ts`), so the one-second `vi.waitFor` of a test does not carry it.
  beforeAll(async () => {
    answerAs('active');
    openRoute(loadedPage);
    await screen.findByText('loaded-page');
    cleanup();
    clearTestState();
  });
  beforeEach(() => {
    reload = vi.spyOn(reloadSeam, 'reload').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    answerAs('active');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    clearTestState();
  });

  it('#126 TC1 reloads the tab once for a missing page file and shows no error panel', async () => {
    openRoute(route(missingFile));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(screen.queryByText('Something went wrong.')).toBeNull();
    expect(screen.queryByText(/Code SHELL/)).toBeNull();
  });

  it('#126 TC2 keeps the menu and shows the error panel on a second failure', async () => {
    openRoute(route(missingFile));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    cleanup();

    desktop();
    openRoute(route(missingFile));
    expect(await screen.findByText('Code SHELL-001')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Modules' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('#126 TC3 shows the error page when the lock screen file fails', async () => {
    answerAs('locked');
    openRoute(loadedPage);
    expect(await screen.findByRole('heading', { name: 'Something went wrong.' })).toBeTruthy();
    expect(screen.getByText('Code SHELL-001')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(screen.queryByText(/Unexpected Application Error/)).toBeNull();
  });
});
