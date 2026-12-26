import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LedgerPage, StockLine } from '@loomtiq/contracts';
import {
  inventorySample,
  MemoryInventoryReadApi,
  type InventoryReadApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import StockPage from './stock-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({ grants: [] }),
);

/** The stock the page reads; the whole sample unless a test sets its own. */
const stock = vi.hoisted((): { api: InventoryReadApi | undefined } => ({ api: undefined }));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => stock.api ?? new MemoryInventoryReadApi(),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const stockRight = { module: 'inventory', menu: 'stock', actions: ['view'] };
const requestRight = { module: 'quality', menu: 'request', actions: ['view'] };
const dispositionRight = { module: 'quality', menu: 'disposition', actions: ['save'] };
const transferRight = { module: 'inventory', menu: 'transfer', actions: ['save'] };
const requestId = '0199b2a0-7c31-7abc-8def-790000000001';
const [sampleLine] = inventorySample.lines;
const [sampleMovement] = Object.values(inventorySample.ledger).flat();
if (!sampleLine || !sampleMovement) throw new Error('The sample holds no stock.');
const [availableLine] = inventorySample.lines.filter((line) => line.status === 'available');

afterEach(() => {
  cleanup();
  stock.api = undefined;
});

function Address() {
  return <p>{useLocation().pathname}</p>;
}

/** Opens the page on the first available line of the sample and returns its Move button. */
async function openMoveButton() {
  if (!availableLine?.handlingUnit) throw new Error('The sample has no such unit.');
  const { code } = availableLine.handlingUnit;
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={['/inventory/stock']}>
        <StockPage />
      </MemoryRouter>
    </UiKitProvider>,
  );
  const table = within(await screen.findByRole('table', { name: 'Stock' }));
  const [firstItem] = table.getAllByRole('button', { name: /^ITEM-/ });
  if (firstItem === undefined) throw new Error('The table has no line.');
  fireEvent.click(firstItem);
  const card = within(await screen.findByRole('region', { name: code }));
  return card.getByRole('button', { name: 'Move' });
}

/** Opens the stock page on one line that waits for quality and presses Release. */
async function releaseAwaitingLine(ledger: MemoryInventoryReadApi['ledger']) {
  const line: StockLine = {
    ...sampleLine,
    handlingUnit: null,
    status: 'quality_hold',
    statusReason: 'awaiting_qc',
  };
  const store = new MemoryInventoryReadApi({ ...inventorySample, lines: [line] });
  store.ledger = ledger;
  stock.api = store;
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={['/inventory/stock']}>
        <Link to="/elsewhere">Leave</Link>
        <Routes>
          <Route path="/inventory/stock" element={<StockPage />} />
          <Route path="*" element={<Address />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
  const table = within(await screen.findByRole('table', { name: 'Stock' }));
  fireEvent.click(table.getByRole('button', { name: /^ITEM-/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Release' }));
}

/** The movement that brought the line to inspection. */
const movedToInspection = () =>
  Promise.resolve({
    rows: [
      {
        ...sampleMovement,
        direction: 'in' as const,
        sourceDocument: { type: 'inspection_request', id: requestId, code: 'IR-1' },
      },
    ],
    nextPageToken: null,
  });

describe('the stock page', () => {
  it('#1765 TC5 turns Move on only with the transfer permission', async () => {
    session.grants = [stockRight];
    expect(await openMoveButton()).toBeDisabled();
    cleanup();

    session.grants = [stockRight, transferRight];
    expect(await openMoveButton()).toBeEnabled();
  });

  it.each([
    {
      right: 'may decide',
      grants: [requestRight, dispositionRight],
      opens: `/quality/requests/${requestId}`,
    },
    { right: 'only sees inspections', grants: [requestRight], opens: '/quality/worklist' },
  ])('#1766 TC4 opens $opens for a person who $right', async ({ grants, opens }) => {
    session.grants = [stockRight, ...grants];

    await releaseAwaitingLine(movedToInspection);

    expect(await screen.findByText(opens)).toBeInTheDocument();
  });

  it('#1766 TC4 opens the worklist when the movements cannot be read', async () => {
    session.grants = [stockRight, requestRight, dispositionRight];

    await releaseAwaitingLine(() => Promise.reject(new Error('The read failed.')));

    expect(await screen.findByText('/quality/worklist')).toBeInTheDocument();
  });

  it('#1766 TC4 stays where the person went while the request was looked up', async () => {
    session.grants = [stockRight, requestRight, dispositionRight];
    let answerLookup: (page: LedgerPage) => void = () => undefined;
    const lookup = new Promise<LedgerPage>((resolve) => {
      answerLookup = resolve;
    });
    let reads = 0;
    // The card reads the history first; the second read is the lookup.
    await releaseAwaitingLine(() => (++reads === 1 ? movedToInspection() : lookup));

    fireEvent.click(screen.getByRole('link', { name: 'Leave' }));
    await act(async () => answerLookup(await movedToInspection()));

    expect(reads).toBe(2);
    expect(screen.getByText('/elsewhere')).toBeInTheDocument();
  });

  it('#1766 turns Put on hold on with the status permission', async () => {
    session.grants = [
      stockRight,
      { module: 'inventory', menu: 'status-change', actions: ['save'] },
    ];

    expect(await openMoveButton()).toBeDisabled();

    expect(screen.getByRole('button', { name: 'Put on hold' })).toBeEnabled();
  });
});
