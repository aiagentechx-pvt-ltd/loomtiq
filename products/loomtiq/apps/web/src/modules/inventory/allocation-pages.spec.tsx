import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryMaterialRequestApi,
  materialRequestSample,
  type MaterialRequestApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { navigationLabels } from '../../test/nav-labels';
import AllocationBoardPage from './allocation-board-page';
import IssuePage from './issue-page';
import { webRoutes } from '../registry';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({
    grants: [],
  }),
);
const store = vi.hoisted((): { api: MaterialRequestApi | null } => ({ api: null }));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpMaterialRequestApi: () => store.api,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const viewRight = { module: 'inventory', menu: 'material-request', actions: ['view'] };
const issueRight = { module: 'inventory', menu: 'issue-production', actions: ['save'] };
const request = materialRequestSample.requests[0];
const allocateCommandId = '0199b2a0-7c31-7abc-8def-990000000001';

afterEach(() => {
  cleanup();
  session.grants = [];
  store.api = null;
});

async function allocatedApi(): Promise<MaterialRequestApi> {
  const api = new MemoryMaterialRequestApi();
  await api.allocate({
    commandId: allocateCommandId,
    businessDate: '2026-12-11',
    requestLineIds: request.lines.map((line) => line.lineId),
  });
  return api;
}

function renderAt(path: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/inventory/allocation" element={<AllocationBoardPage />} />
          <Route path="/inventory/issue/*" element={<IssuePage />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('allocation pages', () => {
  it('MRI-T18 TC1 shows the Allocation board link under Inventory only with the view right', () => {
    expect(navigationLabels([viewRight])).toEqual([
      'Inventory / Allocation board',
      'Inventory / Raise material request',
    ]);
    expect(navigationLabels([])).toEqual([]);
  });

  it('MRI-T18 TC1 denies the typed board address without the view right', async () => {
    store.api = new MemoryMaterialRequestApi();
    renderAt('/inventory/allocation');

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('MRI-T18 TC2 opens the issue page for the request of an allocated row, with its number in the crumb', async () => {
    session.grants = [viewRight, issueRight];
    store.api = await allocatedApi();
    renderAt('/inventory/allocation');

    const table = await screen.findByRole('table', { name: 'Allocation board' });
    const [issueLink] = await within(table).findAllByRole('link', { name: 'Issue' });
    const issueHref = issueLink.getAttribute('href') ?? '';
    cleanup();
    renderAt(issueHref);

    const crumbs = await screen.findByRole('navigation', { name: /breadcrumb/i });
    expect(await within(crumbs).findByText(request.number)).toBeInTheDocument();
    expect(within(crumbs).getByText('Allocation board')).toBeInTheDocument();
    expect(within(crumbs).queryByText(request.materialRequestId)).toBeNull();
  });

  it('MRI-T18 TC2 denies the issue page without the issue right', async () => {
    session.grants = [viewRight];
    store.api = await allocatedApi();
    renderAt(`/inventory/issue/${request.materialRequestId}`);

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });
});

describe('allocation route frame', () => {
  it('#822 TC1 the allocation route owns its frame and draws no shell subtitle', () => {
    const route = webRoutes.find((item) => item.path === 'inventory/allocation');
    expect(route?.ownsFrame).toBe(true);
    expect(route?.subtitleKey).toBeUndefined();
  });
});
