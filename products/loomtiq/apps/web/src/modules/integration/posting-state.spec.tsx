import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { MemoryGateApi } from '@loomtiq/gate/ui';
import { MemoryIntegrationApi } from '@loomtiq/integration/ui';
import { MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import {
  MemoryPurchasingApi,
  receivingSampleIds,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import GatePage from '../gate/gate-page';
import InboundPage from '../purchasing/inbound-page';
import ReceivingPage from '../purchasing/receiving-page';

type SignedInMenu = Pick<MenuResponse, 'menus' | 'activeBranchId'>;

const wiring = vi.hoisted(
  (): {
    menu: SignedInMenu;
    integration: MemoryIntegrationApi | null;
    purchasing: MemoryPurchasingApi | null;
  } => ({ menu: { menus: [], activeBranchId: null }, integration: null, purchasing: null }),
);

vi.mock('../../session/session', () => ({ useSession: () => ({ menu: wiring.menu }) }));
vi.mock('@loomtiq/gate/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/gate/ui')>()),
  httpGateApi: () => new MemoryGateApi(),
}));
vi.mock('@loomtiq/integration/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/integration/ui')>()),
  httpIntegrationApi: () => wiring.integration,
}));
vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => wiring.purchasing,
}));
vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => new MemoryInventoryReadApi(),
  listLocations: () =>
    Promise.resolve({
      rows: [{ id: receivingSampleIds.location, code: 'QA-01', name: 'QA', type: 'quality' }],
      nextPageToken: null,
    }),
}));

const pageGrants = [
  { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] },
  { module: 'purchasing', menu: 'goods-receipt', actions: ['save'] },
  { module: 'gate', menu: 'visit', actions: ['view'] },
];
const deliveryGrant = { module: 'integration', menu: 'delivery', actions: ['view'] };

/** Signs a person in at a branch that has a connection, where three documents failed. */
async function signIn({
  menus = [...pageGrants, deliveryGrant],
  branchId,
}: { menus?: SignedInMenu['menus']; branchId?: string } = {}) {
  const integration = new MemoryIntegrationApi({ withSampleConnections: true });
  const [connected] = (await integration.health()).rows;
  if (connected === undefined) {
    throw new Error('The sample store has no connection.');
  }
  const health = vi.spyOn(integration, 'health');
  const backlog = vi
    .spyOn(integration, 'backlog')
    .mockResolvedValue({ failed: 3, pending: 5, olderThanOneDay: 0 });
  wiring.integration = integration;
  wiring.purchasing = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  wiring.menu = { menus, activeBranchId: branchId ?? connected.branch.id };
  return { health, backlog, connectionId: connected.connection.id };
}

function WhereAmI() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{`${pathname}${search}`}</p>;
}

function openPage(address: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[address]}>
        <Routes>
          <Route path="/purchasing/inbound" element={<InboundPage />} />
          <Route path="/purchasing/receiving/*" element={<ReceivingPage />} />
          <Route path="/purchasing/gate" element={<GatePage />} />
          <Route path="/connectors/runs" element={<WhereAmI />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

async function postingIssuesTile() {
  const tile = (await screen.findByText('Posting issues')).parentElement;
  if (tile === null) {
    throw new Error('The Posting issues tile was not found.');
  }
  return within(tile);
}

beforeEach(() => {
  // The gate page reads the weight units with fetch.
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(Response.json({ ['data']: { rows: [], total: 0, page: 1, pageSize: 100 } })),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the posting state', () => {
  it('#1756 TC1 gives one figure to three places: the inbound tile', async () => {
    const { connectionId } = await signIn();
    openPage('/purchasing/inbound');

    const tile = await postingIssuesTile();
    expect(await tile.findByText('3 failed, 5 waiting')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Posting issues/ }));

    expect(await screen.findByTestId('where')).toHaveTextContent(
      `/connectors/runs?connection=${connectionId}`,
    );
  });

  it('#1756 TC1 gives one figure to three places: the review of a receipt', async () => {
    await signIn();
    openPage(`/purchasing/receiving/${receivingSampleIds.expectedReceipt}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));

    expect(await screen.findByText('At this branch: 3 failed, 5 waiting')).toBeInTheDocument();
  });

  it('#1756 TC1 gives one figure to three places: the gate', async () => {
    const { connectionId } = await signIn();
    openPage('/purchasing/gate');

    expect(await screen.findByRole('alert')).toHaveTextContent('3 failed, 5 waiting');
    fireEvent.click(screen.getByRole('button', { name: 'Open runs' }));

    expect(await screen.findByTestId('where')).toHaveTextContent(
      `/connectors/runs?connection=${connectionId}`,
    );
  });

  it('#1756 TC1 tries again after the count did not load', async () => {
    const { backlog } = await signIn();
    backlog.mockRejectedValueOnce(new Error('The count is not there.'));
    openPage('/purchasing/inbound');

    const tile = await postingIssuesTile();
    expect(await tile.findByText('Could not be loaded. Try again')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Posting issues/ }));

    expect(await tile.findByText('3 failed, 5 waiting')).toBeInTheDocument();
  });

  it('#1756 TC1 still counts when the connections did not load, and opens the runs of all', async () => {
    const { health } = await signIn();
    health.mockRejectedValue(new Error('The connections are not there.'));
    openPage('/purchasing/inbound');

    const tile = await postingIssuesTile();
    expect(await tile.findByText('3 failed, 5 waiting')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Posting issues/ }));

    expect(await screen.findByTestId('where')).toHaveTextContent(/^\/connectors\/runs$/);
  });

  it('#1756 TC2 does not say that all is posted when the connections did not load', async () => {
    const { health, backlog } = await signIn();
    health.mockRejectedValueOnce(new Error('The connections are not there.'));
    backlog.mockResolvedValue({ failed: 0, pending: 0, olderThanOneDay: 0 });
    openPage('/purchasing/inbound');

    const tile = await postingIssuesTile();
    expect(await tile.findByText('Could not be loaded. Try again')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Posting issues/ }));

    expect(await tile.findByText('0 failed, 0 waiting')).toBeInTheDocument();
  });

  it('#1756 TC2 says when nothing is connected, and does not count', async () => {
    const { health, backlog } = await signIn({ branchId: 'branch-without-connection' });
    openPage('/purchasing/inbound');

    await waitFor(async () => {
      const tile = await postingIssuesTile();
      expect(tile.getByText('No connected system yet')).toBeInTheDocument();
    });
    expect(health).toHaveBeenCalledTimes(1);
    expect(backlog).not.toHaveBeenCalled();
  });

  it('#1756 TC3 says there is no access without the right, and asks nothing', async () => {
    const { health, backlog } = await signIn({ menus: pageGrants });
    openPage('/purchasing/inbound');

    const tile = await postingIssuesTile();
    expect(tile.getByText('You do not have access to this figure')).toBeInTheDocument();
    expect(health).not.toHaveBeenCalled();
    expect(backlog).not.toHaveBeenCalled();
  });

  it('#1756 TC3 asks nothing, and does not say that nothing is connected, without a branch', async () => {
    const { health } = await signIn();
    wiring.menu = { ...wiring.menu, activeBranchId: null };
    openPage('/purchasing/inbound');

    const tile = await postingIssuesTile();
    expect(tile.getByText('You do not have access to this figure')).toBeInTheDocument();
    expect(health).not.toHaveBeenCalled();
  });
});
