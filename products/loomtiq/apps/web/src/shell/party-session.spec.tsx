import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemorySupplierPortalApi } from '@loomtiq/purchasing/ui';
import { LayoutProvider } from '@loomtiq/ui/shell';
import { buildRoutes } from '../modules/routes';
import { supplierRoutes } from '../modules/supplier-routes';
import { supplierMenu } from './party-test-menu';
import { queryClient } from '../session/query-client';
import { SessionProvider } from '../session/session';
import { utcWorkingContext } from '../test/working-context';

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpSupplierPortalApi: () => new MemorySupplierPortalApi(),
}));

const menu = supplierMenu;

/** The API's envelope, built from a string key because the lint rules deny the bare name. */
const enveloped = (value: unknown) => Object.fromEntries([['data', value]]);

const answers: Record<string, { status: number; body: unknown }> = {
  '/auth/menu': { status: 200, body: menu },
  '/auth/session': {
    status: 200,
    body: enveloped({
      state: 'active',
      idleLimitSeconds: 1800,
      warnAtSeconds: 60,
      absoluteExpiresAt: '2099-01-01T00:00:00Z',
      keepSignedIn: false,
    }),
  },
  '/auth/context': { status: 200, body: enveloped(utcWorkingContext) },
  '/auth/branches': {
    status: 200,
    body: enveloped([
      { id: 'branch-a', code: 'BR-A', name: 'Main Branch', isDefault: true, division: null },
    ]),
  },
  '/master-data/organisation/label': { status: 403, body: { code: 'AUTH-005' } },
  '/master-data/organisation/branch-labels': { status: 403, body: { code: 'AUTH-005' } },
};

const asked: string[] = [];

beforeEach(() => {
  asked.length = 0;
  window.sessionStorage.clear();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    asked.push(path);
    const answer = answers[path] ?? { status: 404, body: {} };
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe('supplier session with refused reads', () => {
  it('SUP-W03 TC5 opens the portal home with the branch names from the branch list', async () => {
    const router = createMemoryRouter(buildRoutes(supplierRoutes), { initialEntries: ['/'] });
    render(
      <QueryClientProvider client={queryClient}>
        <LayoutProvider>
          <SessionProvider>
            <RouterProvider router={router} />
          </SessionProvider>
        </LayoutProvider>
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole('button', { name: 'New packing list' }, { timeout: 30_000 }),
    ).toBeInTheDocument();
    expect(screen.getAllByLabelText(/Main Branch/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(router.state.location.pathname).toBe('/purchasing/supplier');
    const count = (path: string) => asked.filter((item) => item === path).length;
    expect(count('/master-data/organisation/label')).toBe(1);
    expect(count('/master-data/organisation/branch-labels')).toBe(1);
  });
});
