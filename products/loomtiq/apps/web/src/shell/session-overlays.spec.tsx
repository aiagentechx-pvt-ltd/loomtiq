import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { LayoutProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../session/menu';
import type { useSession } from '../session/session';

type Session = ReturnType<typeof useSession>;

const files = vi.hoisted(() => ({
  warningLoads: 0,
  lockLoads: 0,
  warningMissing: false,
  lockMissing: false,
  session: undefined as unknown,
}));

vi.mock('../session/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../session/session')>()),
  useSession: () => files.session,
}));

const menu: MenuResponse = {
  user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
  activeBranchId: 'branch-a',
  assignment: { level: 'branch', branchId: 'branch-a' },
  branches: ['branch-a'],
  menus: [],
  accessExpiresAt: null,
};

function sessionIn(overrides: Partial<Session>): Session {
  return {
    status: 'ready',
    signedOutReason: null,
    menu,
    locked: false,
    idle: null,
    stay: async () => ({ ok: true }),
    unlock: async () => ({ ok: true }),
    switchFailure: null,
    dirty: false,
    setDirty: () => undefined,
    saveDirty: undefined,
    setOrganisationName: () => undefined,
    switchBranch: async () => undefined,
    switching: false,
    switched: null,
    goneBranchIds: [],
    chooser: null,
    chooseBranch: async () => undefined,
    noBranch: null,
    requestBranchAccess: async () => undefined,
    checkBranchAccess: async () => undefined,
    openAssignedBranch: async () => undefined,
    clearForSignOut: () => undefined,
    ...overrides,
  };
}

const idleClock = {
  lastBeat: Date.now(),
  warnAtSeconds: 240,
  idleLimitSeconds: 300,
  absoluteExpiresAt: Date.now() + 3_600_000,
};

const active = sessionIn({ idle: { clock: idleClock, phase: 'active' } });
const warning = sessionIn({ idle: { clock: idleClock, phase: 'warn' } });
const locked = sessionIn({ locked: true, idle: { clock: idleClock, phase: 'active' } });

let moveTo: (next: Session) => void;

let ShellLayout: typeof import('./layout').ShellLayout;

function Shell() {
  const [, setShown] = useState(0);
  moveTo = (next) => {
    files.session = next;
    act(() => setShown((count) => count + 1));
  };
  return <ShellLayout routes={[]} />;
}

function show(first: Session) {
  files.session = first;
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Shell />,
        errorElement: <p>Error page</p>,
        children: [{ index: true, element: <p>Screen content</p> }],
      },
    ],
    { initialEntries: ['/'] },
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <LayoutProvider>
        <RouterProvider router={router} />
      </LayoutProvider>
    </QueryClientProvider>,
  );
}

describe('ShellLayout session overlays', () => {
  let quiet: ReturnType<typeof vi.spyOn>;

  // A loaded file stays loaded for the whole run; each test starts with none loaded.
  beforeEach(async () => {
    vi.resetModules();
    vi.doMock('./session-warning', async (importOriginal) => {
      files.warningLoads += 1;
      if (files.warningMissing) {
        throw new Error('session-warning chunk is gone');
      }
      return importOriginal();
    });
    vi.doMock('./session-lock', async (importOriginal) => {
      files.lockLoads += 1;
      if (files.lockMissing) {
        throw new Error('session-lock chunk is gone');
      }
      return importOriginal();
    });
    ({ ShellLayout } = await import('./layout'));
    files.warningLoads = 0;
    files.lockLoads = 0;
    files.warningMissing = false;
    files.lockMissing = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    quiet.mockRestore();
    vi.unstubAllGlobals();
  });

  it('ROB-T03 TC1 keeps the shell when the idle warning file fails to load', async () => {
    files.warningMissing = true;
    show(active);
    await screen.findByText('Screen content');
    quiet.mockClear();
    moveTo(warning);
    // React reports the failed warning to the nearest boundary; wait until it has.
    await waitFor(() => expect(quiet).toHaveBeenCalled());
    expect(screen.getByText('Screen content')).toBeTruthy();
    expect(screen.getByRole('navigation')).toBeTruthy();
    expect(screen.queryByText('Still there?')).toBeNull();
    expect(screen.queryByText('Error page')).toBeNull();
  });

  it('ROB-T03 TC2 still locks the page when the idle warning file fails to load', async () => {
    files.warningMissing = true;
    const { container } = show(active);
    await screen.findByText('Screen content');
    moveTo(locked);
    expect(await screen.findByLabelText('Password')).toBeTruthy();
    expect(container.hasAttribute('inert')).toBe(true);
  });

  it('ROB-T03 TC3 never shows the shell unlocked when the lock screen file fails to load', async () => {
    files.lockMissing = true;
    show(active);
    await screen.findByText('Screen content');
    moveTo(locked);
    expect(await screen.findByText('Error page')).toBeTruthy();
    expect(screen.queryByText('Screen content')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('ROB-T03 TC4 asks for the warning and the lock files once, before any warning shows', async () => {
    show(active);
    await screen.findByText('Screen content');
    await act(async () => undefined);
    expect(files.warningLoads).toBe(1);
    expect(files.lockLoads).toBe(1);
    expect(screen.queryByText('Still there?')).toBeNull();
  });

  it('ROB-T03 TC5 reports no failure from an early load, and a later warning still loads', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    files.warningMissing = true;
    show(active);
    await screen.findByText('Screen content');
    await act(async () => undefined);
    files.warningMissing = false;
    moveTo(warning);
    expect(await screen.findByText('Still there?')).toBeTruthy();
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
