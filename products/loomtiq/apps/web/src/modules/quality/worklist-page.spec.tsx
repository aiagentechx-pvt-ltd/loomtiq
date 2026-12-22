import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocationRow } from '@loomtiq/contracts';
import { listLocations } from '@loomtiq/inventory/ui';
import { MemoryInspectionApi } from '@loomtiq/quality/ui';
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

vi.mock('@loomtiq/quality/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@loomtiq/quality/ui')>();
  return {
    ...actual,
    httpQualityApi: () => new actual.MemoryQualityReadApi(),
    httpInspectionApi: () => new actual.MemoryInspectionApi(),
  };
});

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const viewRight = { module: 'quality', menu: 'request', actions: ['view'] };
const moveRight = { module: 'quality', menu: 'inspection-move', actions: ['save'] };
const inspectViewRight = { module: 'quality', menu: 'inspection', actions: ['view'] };
const inspectRight = { module: 'quality', menu: 'inspection', actions: ['save'] };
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
      <MemoryRouter initialEntries={['/quality/worklist']}>
        <Routes>
          <Route path="/quality/worklist" element={<WorklistPage />} />
          <Route path="/quality/inspections/*" element={<p>capture-opened</p>} />
        </Routes>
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

  it('#964 TC1 offers Start and Continue with the inspection right and opens the capture page', async () => {
    session.grants = [viewRight, inspectRight, inspectViewRight];
    renderPage();
    expect((await screen.findAllByRole('button', { name: 'Start' })).length).toBeGreaterThan(0);
    const [continueButton] = await screen.findAllByRole('button', { name: 'Continue' });
    if (!continueButton) {
      throw new Error('The sample worklist has no in-progress card.');
    }
    await userEvent.setup().click(continueButton);
    expect(await screen.findByText('capture-opened')).toBeInTheDocument();
  });

  it('#1001 TC10 reads the standards for the chips only with the inspection view right', async () => {
    const setup = vi.spyOn(MemoryInspectionApi.prototype, 'setup');

    session.grants = [viewRight];
    renderPage();
    await screen.findAllByRole('button', { name: /^IR-\d+/ });
    expect(setup).not.toHaveBeenCalled();
    expect(screen.queryByRole('tablist', { name: 'Test type' })).toBeNull();
    cleanup();

    session.grants = [viewRight, inspectViewRight];
    renderPage();
    expect(await screen.findByRole('tablist', { name: 'Test type' })).toBeInTheDocument();
    expect(setup).toHaveBeenCalled();
  });

  it('#964 TC1 offers no Start or Continue without the inspection right', async () => {
    session.grants = [viewRight];
    renderPage();
    await screen.findAllByRole('button', { name: /^IR-\d+/ });
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  });
});
