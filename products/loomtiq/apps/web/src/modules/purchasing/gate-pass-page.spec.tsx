import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryPurchasingApi,
  MemoryPurchasingReadApi,
  receivingSampleIds,
  receivingSamplePeople,
  sampleGatePassSheet,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import GatePassPage from './gate-pass-page';
import InboundPage from './inbound-page';

interface Grant {
  module: string;
  menu: string;
  actions: string[];
}

const signedIn = vi.hoisted((): { grants: Grant[]; client: MemoryPurchasingApi | null } => ({
  grants: [],
  client: null,
}));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => signedIn.client,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: signedIn.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  signedIn.grants = [];
  signedIn.client = null;
});

function newClient() {
  const client = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  signedIn.client = client;
  return client;
}

const viewRight = { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] };
const issueRight = { module: 'purchasing', menu: 'gate-pass', actions: ['save'] };

const quietDay = {
  businessDate: '2026-12-09',
  expectedToday: 0,
  overdue: 0,
  unloading: 0,
  openGoodsReceipts: 0,
  openWithDiscrepancies: 0,
  unloadingAverageMinutes: null,
  activeTotal: 0,
  nextSevenDaysTotal: 0,
};

function GatePassPathProbe() {
  const receiptPath = useParams()['*'];
  return <p>{`gate-pass:${receiptPath ?? ''}`}</p>;
}

function renderGatePassPage() {
  vi.spyOn(newClient(), 'gatePassSheet').mockResolvedValue(
    sampleGatePassSheet(receivingSampleIds.expectedReceipt, { issued: false }),
  );
  const path = `/purchasing/gate-pass/${receivingSampleIds.expectedReceipt}`;
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/purchasing/gate-pass/*" element={<GatePassPage />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

async function firstReceiptRow() {
  const { rows } = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 5 });
  const row = rows.find((item) => item.expectedReceiptId !== null);
  if (!row?.expectedReceiptId || !row.expectedReceiptNumber) {
    throw new Error('The sample has no expected receipt row.');
  }
  return { ...row, expectedReceiptId: row.expectedReceiptId, number: row.expectedReceiptNumber };
}

describe('gate pass page', () => {
  it('RCV-T20 TC1 shows the issue form only to a user who may issue a gate pass', async () => {
    signedIn.grants = [viewRight];
    renderGatePassPage();
    expect(await screen.findByRole('article', { name: 'Gate pass' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Issue a gate pass' })).toBeNull();
    cleanup();

    signedIn.grants = [viewRight, issueRight];
    renderGatePassPage();
    expect(await screen.findByRole('region', { name: 'Issue a gate pass' })).toBeInTheDocument();
  });

  it('RCV-T20 TC1 denies a user without expected-receipt view', async () => {
    signedIn.grants = [issueRight];
    renderGatePassPage();
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('RCV-T20 TC2 Gate pass on an inbound row opens the gate pass page for that receipt', async () => {
    signedIn.grants = [viewRight];
    const row = await firstReceiptRow();
    const client = newClient();
    vi.spyOn(client, 'inboundBoard').mockResolvedValue({ rows: [row], nextPageToken: null });
    vi.spyOn(client, 'inboundSummary').mockResolvedValue(quietDay);

    render(
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={['/purchasing/inbound']}>
          <Routes>
            <Route path="/purchasing/gate-pass/*" element={<GatePassPathProbe />} />
            <Route path="/purchasing/inbound" element={<InboundPage />} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: `Row actions ${row.number}` }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Gate pass' }));

    await screen.findByText(`gate-pass:${row.expectedReceiptId}`);
  });
});
