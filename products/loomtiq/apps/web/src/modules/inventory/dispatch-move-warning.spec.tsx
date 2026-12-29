// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HandlingUnitView, MoveHandlingUnitsCommand, StockLine } from '@loomtiq/contracts';
import {
  inventorySample,
  MemoryInventoryReadApi,
  type InventoryReadApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import MovementsPage from './movements-page';
import StockPage from './stock-page';

type ReadyDispatches = { dispatchId: string; number: string }[];

const host = vi.hoisted(
  (): {
    grants: MenuResponse['menus'];
    stock: InventoryReadApi | null;
    readyDispatchesOfStock: (stockKeyId: string) => Promise<ReadyDispatches>;
    transferUnits: (command: MoveHandlingUnitsCommand) => Promise<never>;
  } => ({
    grants: [],
    stock: null,
    readyDispatchesOfStock: () => Promise.resolve([]),
    transferUnits: () => Promise.reject(new Error('The test gave no transfer.')),
  }),
);

const bin = {
  id: '0199b2a0-7c31-7abc-8def-770000000004',
  code: 'B-07',
  name: 'Bin 7',
  type: 'storage',
  path: 'WH1/B/07',
};

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => host.stock,
  httpHandlingUnitApi: () => ({
    transferUnits: (command: MoveHandlingUnitsCommand) => host.transferUnits(command),
  }),
  listLocations: () => Promise.resolve({ rows: [bin], nextPageToken: null }),
}));

vi.mock('@loomtiq/shipping/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/shipping/ui')>()),
  httpShippingApi: () => ({
    readyDispatchesOfStock: (stockKeyId: string) => host.readyDispatchesOfStock(stockKeyId),
  }),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: {
      user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
      menus: host.grants,
    } satisfies Pick<MenuResponse, 'menus' | 'user'>,
  }),
}));

vi.mock('../../shell/home-preferences', () => ({
  usePreference: () => ({ value: null, editable: true, save: () => Promise.resolve() }),
}));

const sampleLine = inventorySample.lines.find((line) => line.handlingUnit && line.lot);
if (!sampleLine?.handlingUnit || !sampleLine.lot) {
  throw new Error('The sample has no line with a lot in a unit.');
}

const pallet = sampleLine.handlingUnit;
const lotCode = sampleLine.lot.code;
const chosenLine: StockLine = { ...sampleLine, status: 'available', statusReason: null };
const palletLine: StockLine = {
  ...chosenLine,
  stockKeyId: '0199b2a0-7c31-7abc-8def-770000000021',
};
const nestedLine: StockLine = {
  ...chosenLine,
  stockKeyId: '0199b2a0-7c31-7abc-8def-770000000022',
  handlingUnit: { ...pallet, id: '0199b2a0-7c31-7abc-8def-770000000023', code: 'BOX-1' },
};

/** A pallet with two lines of its own, and one in a box on it. The page lists the chosen line. */
class PalletReadApi extends MemoryInventoryReadApi {
  constructor() {
    super({ ...inventorySample, lines: [chosenLine] });
  }

  override async handlingUnit(handlingUnitId: string): Promise<HandlingUnitView | null> {
    const unit = await super.handlingUnit(handlingUnitId);
    return unit && { ...unit, contents: [chosenLine, palletLine], nestedContents: [nestedLine] };
  }
}

const rights = {
  stock: { module: 'inventory', menu: 'stock', actions: ['view'] },
  ledger: { module: 'inventory', menu: 'ledger', actions: ['view'] },
  transfer: { module: 'inventory', menu: 'transfer', actions: ['save'] },
  dispatch: { module: 'shipping', menu: 'dispatch', actions: ['view'] },
};
const allRights = Object.values(rights);
const withoutDispatches = [rights.stock, rights.ledger, rights.transfer];

const onDispatch = 'On dispatch DSP-00012: moving it stops its gate-out';
const couldNotCheck = 'The ready dispatches could not be checked.';

/** Only this stock key is on a ready dispatch. */
function putOnDispatch(line: StockLine) {
  const read = vi.fn((stockKeyId: string) =>
    Promise.resolve(
      stockKeyId === line.stockKeyId
        ? [{ dispatchId: '0199b2a0-7c31-7abc-8def-770000000010', number: 'DSP-00012' }]
        : [],
    ),
  );
  host.readyDispatchesOfStock = read;
  return read;
}

function show(page: 'stock' | 'movements', grants: MenuResponse['menus']) {
  host.grants = grants;
  host.stock = new PalletReadApi();
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter>{page === 'stock' ? <StockPage /> : <MovementsPage />}</MemoryRouter>
    </UiKitProvider>,
  );
}

async function openMoveOnStockPage(grants = allRights) {
  show('stock', grants);
  const table = within(await screen.findByRole('table', { name: 'Stock' }));
  fireEvent.click(table.getByRole('button', { name: /^ITEM-/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Move' }));
  return within(await screen.findByRole('dialog'));
}

async function openBinTransfer(grants = allRights) {
  show('movements', grants);
  fireEvent.click(await screen.findByRole('button', { name: 'Bin transfer' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Find stock' }), {
    target: { value: lotCode },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  fireEvent.click(await screen.findByRole('button', { name: pallet.code }));
  return within(await screen.findByRole('dialog'));
}

type MoveDialog = Awaited<ReturnType<typeof openBinTransfer>>;

async function pressMove(dialog: MoveDialog) {
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Move to' }));
  fireEvent.click(await screen.findByTitle(bin.path));
  fireEvent.click(dialog.getByRole('button', { name: 'Move' }));
}

function watchTransfers() {
  const transferUnits = vi.fn((_command: MoveHandlingUnitsCommand) =>
    Promise.reject<never>(new Error('The network is gone.')),
  );
  host.transferUnits = transferUnits;
  return transferUnits;
}

/** Move alone sends nothing: only the second confirmation does. */
async function confirmMove(dialog: MoveDialog, transferUnits: ReturnType<typeof watchTransfers>) {
  await pressMove(dialog);
  expect(transferUnits).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm move' }));
  await vi.waitFor(() => expect(transferUnits).toHaveBeenCalledTimes(1));
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

const pages = [
  ['the stock page', openMoveOnStockPage],
  ['Bin transfer', openBinTransfer],
] as const;

describe('moving a unit that holds stock on a ready dispatch', () => {
  it.each([
    ['another line of the pallet', palletLine],
    ['a box on the pallet', nestedLine],
  ])('#2370 TC1 warns on the stock page for %s', async (_what, line) => {
    const read = putOnDispatch(line);
    const transferUnits = watchTransfers();
    const dialog = await openMoveOnStockPage();

    expect(await dialog.findByText(onDispatch)).toBeInTheDocument();
    expect(read.mock.calls.flat().sort()).toEqual(
      [chosenLine, palletLine, nestedLine].map((asked) => asked.stockKeyId).sort(),
    );
    await confirmMove(dialog, transferUnits);
  });

  it('#2370 TC2 warns for a Bin transfer on the movements page', async () => {
    putOnDispatch(nestedLine);
    const transferUnits = watchTransfers();
    const dialog = await openBinTransfer();

    expect(await dialog.findByText(onDispatch)).toBeInTheDocument();
    await confirmMove(dialog, transferUnits);
  });

  it.each(pages)(
    '#2370 TC3 reads no dispatch on %s without the right to see them',
    async (_page, open) => {
      const read = putOnDispatch(chosenLine);
      const transferUnits = watchTransfers();
      const dialog = await open(withoutDispatches);

      await pressMove(dialog);
      await vi.waitFor(() => expect(transferUnits).toHaveBeenCalledTimes(1));
      expect(read).not.toHaveBeenCalled();
      expect(screen.queryByText(onDispatch)).toBeNull();
      expect(screen.queryByText(couldNotCheck)).toBeNull();
    },
  );

  it.each(pages)(
    '#2370 TC4 names a found dispatch on %s, and asks to confirm, when another read fails',
    async (_page, open) => {
      const read = putOnDispatch(nestedLine);
      host.readyDispatchesOfStock = (stockKeyId) =>
        stockKeyId === palletLine.stockKeyId
          ? Promise.reject(new Error('The read failed.'))
          : read(stockKeyId);
      const transferUnits = watchTransfers();
      const dialog = await open();

      expect(await dialog.findByText(onDispatch)).toBeInTheDocument();
      await confirmMove(dialog, transferUnits);
    },
  );

  it.each(pages)(
    '#2370 TC5 says on %s that it could not check, and asks nothing more, when none is found',
    async (_page, open) => {
      host.readyDispatchesOfStock = (stockKeyId) =>
        stockKeyId === nestedLine.stockKeyId
          ? Promise.reject(new Error('The read failed.'))
          : Promise.resolve([]);
      const transferUnits = watchTransfers();
      const dialog = await open();

      expect(await dialog.findByText(couldNotCheck)).toBeInTheDocument();
      await pressMove(dialog);
      await vi.waitFor(() => expect(transferUnits).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole('button', { name: 'Confirm move' })).toBeNull();
    },
  );

  it('#2395 TC2 names the dispatches of several stock keys newest first, each once', async () => {
    const older = { dispatchId: '0199b2a0-7c31-7abc-8def-770000000010', number: 'DSP-00012' };
    const newer = { dispatchId: '0199b2a0-7c31-7abc-8def-770000000011', number: 'DSP-00013' };
    host.readyDispatchesOfStock = (stockKeyId) =>
      Promise.resolve(stockKeyId === chosenLine.stockKeyId ? [older] : [newer, older]);
    const dialog = await openMoveOnStockPage();

    expect(await dialog.findByText(/DSP-00013, DSP-00012:/)).toBeInTheDocument();
  });
});
