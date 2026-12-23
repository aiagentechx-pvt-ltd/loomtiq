import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemorySupplierPortalApi } from '@loomtiq/purchasing/ui';
import { LayoutProvider } from '@loomtiq/ui/shell';
import { buildRoutes } from '../modules/routes';
import { supplierRoutes } from '../modules/supplier-routes';
import { supplierMenu } from './party-test-menu';
import type { MenuResponse } from '../session/menu';
import { utcWorkingContext } from '../test/working-context';

const files = vi.hoisted((): { session: unknown } => ({ session: undefined }));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpSupplierPortalApi: () => new MemorySupplierPortalApi(),
}));

vi.mock('../session/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../session/session')>()),
  useSession: () => files.session,
}));

vi.mock('../session/working-context', () => ({
  readWorkingContext: () => Promise.resolve(utcWorkingContext),
}));

afterEach(cleanup);

const menu: MenuResponse = { ...supplierMenu, organisationName: 'Northwind' };

function showAt(
  path: string,
  shown: MenuResponse = menu,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
) {
  files.session = {
    status: 'ready',
    menu: shown,
    locked: false,
    idle: null,
    dirty: false,
    goneBranchIds: [],
    switching: false,
    switched: null,
    switchFailure: null,
    setDirty: () => undefined,
  };
  const router = createMemoryRouter(buildRoutes(supplierRoutes), { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LayoutProvider storage={storage}>
        <RouterProvider router={router} />
      </LayoutProvider>
    </QueryClientProvider>,
  );
  return router;
}

describe('supplier portal shell', () => {
  it('SUP-W03 TC1 opens the supplier home from / and names the supplier in the header', async () => {
    const router = showAt('/');
    expect(
      await screen.findByRole('button', { name: 'New packing list' }, { timeout: 30_000 }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/purchasing/supplier');
    expect(screen.getAllByText(/Asha Traders \(SUP-0001\)/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Northwind/)).toBeNull();
    expect(document.querySelector('.lq-frame-header.chrome-ink-light-compact')).not.toBeNull();
  });

  it('SUP-W03 TC1 keeps the supplier ink out of the stored layout', async () => {
    const writes: string[] = [];
    showAt('/', menu, { getItem: () => null, setItem: (_key, value) => void writes.push(value) });
    await screen.findByRole('button', { name: 'New packing list' }, { timeout: 30_000 });
    expect(document.querySelector('.lq-frame-header.chrome-ink-light-compact')).not.toBeNull();
    expect(writes.length).toBeGreaterThan(0);
    for (const written of writes) {
      expect(written).not.toContain('"topColour":"ink"');
      expect(written).not.toContain('"railColour":"ink"');
    }
  });

  it('SUP-W03 TC2 refuses the portal route to a staff menu that holds the portal key', async () => {
    showAt('/purchasing/supplier', { ...menu, user: { ...menu.user, party: null } });
    expect(
      await screen.findByText('Code AUTH-005', undefined, { timeout: 30_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New packing list' })).toBeNull();
  });
});
