// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StockLine } from '@loomtiq/contracts';
import {
  inventorySample,
  InventoryCommandFailure,
  MemoryInventoryReadApi,
  type InventoryReadApi,
} from '@loomtiq/inventory/ui';
import type { MenuResponse } from '../../session/menu';
import { SignedIn } from '../signed-in';
import MovementsPage from './movements-page';
import StockPage from './stock-page';
import { looseLine, looseName, movedKeyId, targetPlace } from './stock-change-fixtures';

const host = vi.hoisted(
  (): {
    stock: InventoryReadApi | null;
    transfer: () => Promise<unknown>;
    returnFromProduction: () => Promise<unknown>;
  } => ({
    stock: null,
    transfer: () => Promise.reject(new Error('The network is gone.')),
    returnFromProduction: () => Promise.reject(new Error('The network is gone.')),
  }),
);

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => host.stock,
  httpInventoryCommandApi: () => ({
    transfer: () => host.transfer(),
    returnFromProduction: () => host.returnFromProduction(),
  }),
  // One place of each asked type, named after it.
  listLocations: (_fetch: unknown, { type = '' }: { type?: string }) =>
    Promise.resolve({
      rows: type.split(',').map((asked, index) => ({
        ...targetPlace,
        id: `0199b2a0-7c31-7abc-8def-77000000010${index}`,
        type: asked,
        path: asked,
      })),
      nextPageToken: null,
    }),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: {
      user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
      menus: [
        { module: 'inventory', menu: 'stock', actions: ['view'] },
        { module: 'inventory', menu: 'ledger', actions: ['view'] },
        { module: 'inventory', menu: 'transfer', actions: ['save'] },
        { module: 'inventory', menu: 'return-production', actions: ['save'] },
      ],
    } satisfies Pick<MenuResponse, 'menus' | 'user'>,
  }),
}));

vi.mock('../../shell/home-preferences', () => ({
  usePreference: () => ({ value: null, editable: true, save: () => Promise.resolve() }),
}));

const productionLine: StockLine = {
  ...looseLine,
  location: { ...looseLine.location, type: 'production', code: 'FL-1', path: 'Floor / FL-1' },
};

const settleFirst = 'The result of the last change is not known. Send it again first.';

const lostAnswer = () => Promise.reject(new Error('The network is gone.'));

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  host.returnFromProduction = lostAnswer;
});

/** Opens one page as if the person came from the other. */
function goTo(page: 'stock' | 'movements') {
  cleanup();
  const store = new MemoryInventoryReadApi({ ...inventorySample, lines: [productionLine] });
  host.stock = store;
  render(
    <SignedIn>
      <MemoryRouter>{page === 'stock' ? <StockPage /> : <MovementsPage />}</MemoryRouter>
    </SignedIn>,
  );
  return store;
}

async function startOnMovements(action: 'Bin transfer' | 'Return') {
  fireEvent.click(await screen.findByRole('button', { name: action }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Find stock' }), {
    target: { value: looseName },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  fireEvent.click(await screen.findByRole('button', { name: looseName }));
}

async function openCard() {
  const table = within(await screen.findByRole('table', { name: 'Stock' }));
  fireEvent.click(table.getByRole('button', { name: /^ITEM-/ }));
  return within(await screen.findByRole('region', { name: looseName }));
}

/** Fills in the open dialog and sends it; no answer comes back. */
async function sendWithoutAnswer(placeField: string, button: string) {
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: placeField }));
  fireEvent.click(await screen.findByTitle('storage'));
  fireEvent.click(dialog.getByRole('button', { name: button }));
  await dialog.findByRole('alert');
}

describe('a move without an answer, seen from the other page', () => {
  it('#2374 TC1 stops a move on the stock page until the return is settled', async () => {
    goTo('movements');
    await startOnMovements('Return');
    await sendWithoutAnswer('Return to', 'Return');

    goTo('stock');
    const card = await openCard();
    expect(card.getByRole('button', { name: 'Move' })).toBeDisabled();
    expect(card.getByText(settleFirst)).toBeInTheDocument();

    host.returnFromProduction = () =>
      Promise.resolve({ commandId: movedKeyId, movementId: movedKeyId, lineIds: [], lines: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));
    expect(await screen.findByText(`${looseName} was returned`)).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled());
  });

  it.each(['Bin transfer', 'Return'] as const)(
    '#2374 TC2 stops a %s on the movements page while a move has no answer',
    async (action) => {
      goTo('stock');
      fireEvent.click((await openCard()).getByRole('button', { name: 'Move' }));
      await sendWithoutAnswer('Move to', 'Move');

      goTo('movements');
      await startOnMovements(action);

      expect(await screen.findByText(settleFirst)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it('#2384 TC1 reads the stock again when the return sent again is refused', async () => {
    goTo('movements');
    await startOnMovements('Return');
    await sendWithoutAnswer('Return to', 'Return');
    const store = goTo('stock');
    await openCard();
    const listRead = vi.spyOn(store, 'stock');
    const lineRead = vi.spyOn(store, 'stockLine');
    const refusal = 'Production holds less than this now.';
    host.returnFromProduction = () =>
      Promise.reject(new InventoryCommandFailure({ code: 'insufficient_stock', message: refusal }));

    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));

    expect(await screen.findByText(refusal)).toBeInTheDocument();
    await vi.waitFor(() => expect(listRead).toHaveBeenCalled());
    await vi.waitFor(() => expect(lineRead).toHaveBeenCalledWith(productionLine.stockKeyId));
  });

  it('#2374 TC3 offers no receiving place for a return', async () => {
    goTo('movements');
    await startOnMovements('Return');
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Return to' }));

    for (const offered of ['storage', 'staging', 'quality']) {
      expect(await screen.findByTitle(offered)).toBeInTheDocument();
    }
    expect(screen.queryByTitle('receiving')).toBeNull();
  });
});
