import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StockLine } from '@loomtiq/contracts';
import {
  inventorySample,
  materialRequestSample,
  MemoryInventoryReadApi,
  MemoryMaterialRequestApi,
  MemoryStockCountApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import HomePage from './home-page';
import StockPage from './stock-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({ grants: [] }),
);
const apis = vi.hoisted((): { inventory?: unknown; requests?: unknown; counts?: unknown } => ({}));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => apis.inventory,
  httpMaterialRequestApi: () => apis.requests,
  httpStockCountApi: () => apis.counts,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: {
      user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
      menus: session.grants,
    } satisfies Pick<MenuResponse, 'menus' | 'user'>,
  }),
}));

vi.mock('../../shell/home-preferences', () => ({
  usePreference: () => ({ value: null, editable: true, save: () => Promise.resolve() }),
}));

const stockRight = { module: 'inventory', menu: 'stock', actions: ['view'] };
const requestRight = { module: 'inventory', menu: 'material-request', actions: ['view'] };
const countRight = { module: 'inventory', menu: 'stock-count', actions: ['view'] };
const issueRight = { module: 'inventory', menu: 'issue-production', actions: ['save'] };
const request = materialRequestSample.requests[0];
const startPickName = `Start pick ${request.number}`;

beforeEach(async () => {
  const requests = new MemoryMaterialRequestApi();
  await requests.allocate({
    commandId: '0199b2a0-7c31-7abc-8def-990000000001',
    businessDate: '2026-12-11',
    requestLineIds: request.lines.map((line) => line.lineId),
  });
  apis.inventory = new MemoryInventoryReadApi();
  apis.requests = requests;
  apis.counts = new MemoryStockCountApi();
});

afterEach(() => {
  cleanup();
  session.grants = [];
});

function OpenedPath() {
  return <p>opened {useLocation().pathname}</p>;
}

function renderPages(address: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[address]}>
        <Routes>
          <Route path="/inventory/home" element={<HomePage />} />
          <Route path="/inventory/stock" element={<StockPage />} />
          <Route path="*" element={<OpenedPath />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

async function scan(code: string) {
  const box = await screen.findByRole('textbox', { name: 'Scan a code' });
  await userEvent.type(box, `${code}{Enter}`);
  await screen.findByRole('table', { name: 'Stock' });
}

function sampleLine(isWanted: (line: StockLine) => boolean): StockLine {
  const line = inventorySample.lines.find(isWanted);
  if (!line) throw new Error('The sample has no such stock line.');
  return line;
}

describe('what the storekeeper home opens', () => {
  it.each([
    { thing: 'unit', codeOf: (line: StockLine) => line.handlingUnit?.code },
    { thing: 'lot', codeOf: (line: StockLine) => line.lot?.code },
  ])('#1775 TC1 opens the stock page searched for a scanned $thing', async ({ codeOf }) => {
    session.grants = [stockRight];
    const code = codeOf(sampleLine((line) => codeOf(line) !== undefined)) ?? '';
    const stock = vi.spyOn(MemoryInventoryReadApi.prototype, 'stock');
    renderPages('/inventory/home');

    await scan(code);

    expect(screen.getByRole('textbox', { name: /^Search/ })).toHaveValue(code);
    expect(stock).toHaveBeenCalledWith(expect.objectContaining({ search: code }));
  });

  it('#1775 TC1 opens the stock page on a scanned place', async () => {
    session.grants = [stockRight];
    const { location } = sampleLine(() => true);
    const stock = vi.spyOn(MemoryInventoryReadApi.prototype, 'stock');
    renderPages('/inventory/home');

    await scan(location.path);

    expect(stock).toHaveBeenCalledWith(expect.objectContaining({ locationId: location.id }));
    expect(stock).not.toHaveBeenCalledWith(
      expect.not.objectContaining({ locationId: location.id }),
    );
  });

  it('#1775 TC1 shows the path of a place that holds no stock', async () => {
    session.grants = [stockRight];
    const emptyPlace = new URLSearchParams({
      locationId: '0199b2a0-7c31-7abc-8def-990000000002',
      locationPath: 'WH1/A/09',
    });
    renderPages(`/inventory/stock?${emptyPlace.toString()}`);

    expect(await screen.findByText('No stock matches.')).toBeInTheDocument();
    expect(screen.getByText('WH1/A/09')).toBeInTheDocument();
  });

  it('#1775 TC1 opens the stock page searched for a scanned item', async () => {
    session.grants = [stockRight];
    const { item } = sampleLine(() => true);
    vi.spyOn(MemoryInventoryReadApi.prototype, 'scan').mockResolvedValueOnce({
      scanned: '09506000134352',
      gs1Elements: null,
      references: [
        {
          kind: 'variant',
          item,
          variantId: '0199b2a0-7c31-7abc-8def-990000000003',
          gtin: '09506000134352',
        },
      ],
    });
    renderPages('/inventory/home');

    await scan('09506000134352');

    expect(screen.getByRole('textbox', { name: /^Search/ })).toHaveValue(item.code);
  });

  it('#1775 TC2 starts a pick on the issue page of the request', async () => {
    session.grants = [stockRight, requestRight, issueRight];
    renderPages('/inventory/home');

    fireEvent.click(await screen.findByRole('button', { name: startPickName }));

    expect(
      screen.getByText(`opened /inventory/issue/${request.materialRequestId}`),
    ).toBeInTheDocument();
  });

  it('#1775 TC2 needs the issue permission: Start pick is off with its reason', async () => {
    session.grants = [stockRight, requestRight];
    renderPages('/inventory/home');

    const startPick = await screen.findByRole('button', { name: startPickName });

    expect(startPick).toBeDisabled();
    expect(startPick).toHaveAccessibleDescription(
      'Start pick is off: it needs access to issue material.',
    );
  });

  it('#1775 opens a count of the list', async () => {
    session.grants = [stockRight, countRight];
    const [count] = (await new MemoryStockCountApi().counts({ state: 'counting', pageSize: 1 }))
      .rows;
    renderPages('/inventory/home');

    fireEvent.click(await screen.findByRole('button', { name: `Open ${count?.number}` }));

    expect(screen.getByText(`opened /inventory/count/${count?.stockCountId}`)).toBeInTheDocument();
  });
});
