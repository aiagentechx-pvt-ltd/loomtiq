import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocationRow } from '@loomtiq/contracts';
import { listLocations } from '@loomtiq/inventory/ui';
import { MemoryQualityReadApi } from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import WorklistPage from './worklist-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({
    grants: [],
  }),
);

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  listLocations: vi.fn(),
}));

vi.mock('@loomtiq/quality/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/quality/ui')>()),
  httpQualityApi: () => new MemoryQualityReadApi(),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const viewRight = { module: 'quality', menu: 'request', actions: ['view'] };
const moveRight = { module: 'quality', menu: 'inspection-move', actions: ['save'] };
const decideRight = { module: 'quality', menu: 'disposition', actions: ['save'] };
const inspectionPlace: LocationRow = {
  id: '0199b2a0-7c31-7abc-8def-770000000002',
  code: 'INS-01',
  name: 'Inspection area',
  type: 'quality',
  path: 'INS-01',
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  session.grants = [];
});

function renderPage() {
  vi.mocked(listLocations).mockResolvedValue({ rows: [inspectionPlace], nextPageToken: null });
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter>
        <WorklistPage />
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('worklist page', () => {
  it('PICK-09 TC4 loads one page of 500 quality places and offers the move for the move right', async () => {
    session.grants = [viewRight, moveRight];
    renderPage();

    await waitFor(() => {
      expect(listLocations).toHaveBeenCalledWith(fetch, { type: 'quality', pageSize: 500 });
    });
    expect(
      (await screen.findAllByRole('button', { name: /Move to inspection/ })).length,
    ).toBeGreaterThan(0);
  });

  it('INS-T10 TC2 loads no places and offers no move without the move right', async () => {
    session.grants = [viewRight];
    renderPage();

    expect(await screen.findByRole('heading', { name: /Ready/ })).toBeInTheDocument();
    expect(listLocations).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Move to inspection/ })).toBeNull();
  });

  it('INS-U10 TC3 offers Decide with the disposition right and not without it', async () => {
    session.grants = [viewRight, decideRight];
    renderPage();
    expect((await screen.findAllByRole('button', { name: 'Decide' })).length).toBeGreaterThan(0);
    cleanup();

    session.grants = [viewRight];
    renderPage();
    // Wait for the cards, so the missing Decide comes from the right and not from an empty board.
    await screen.findAllByRole('button', { name: /^IR-\d+/ });
    expect(screen.queryByRole('button', { name: 'Decide' })).toBeNull();
  });
});
