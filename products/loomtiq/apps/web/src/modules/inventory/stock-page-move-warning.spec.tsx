// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaceResult, StockLine, TransferCommand } from '@loomtiq/contracts';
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

const stock = vi.hoisted((): { api: InventoryReadApi | undefined } => ({ api: undefined }));

const shipping = vi.hoisted(
  (): {
    readyDispatchesOfStock: (stockKeyId: string) => Promise<{ dispatchId: string; number: string }[]>;
  } => ({
    readyDispatchesOfStock: () => Promise.resolve([]),
  }),
);

const commands = vi.hoisted(
  (): { transfer: (command: TransferCommand) => Promise<PlaceResult> } => ({
    transfer: () => Promise.reject(new Error('The test gave no transfer.')),
  }),
);

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => stock.api ?? new MemoryInventoryReadApi(),
  httpInventoryCommandApi: () => ({
    transfer: (command: TransferCommand) => commands.transfer(command),
    changeStatus: () => Promise.reject(new Error('The test changes no status.')),
  }),
  httpHandlingUnitApi: () => ({
    transferUnits: () => Promise.reject(new Error('The test moves no unit.')),
    changeUnitStatus: () => Promise.reject(new Error('The test changes no unit.')),
  }),
  listLocations: () =>
    Promise.resolve({
      rows: [
        {
          id: '0199b2a0-7c31-7abc-8def-770000000004',
          code: 'B-07',
          name: 'Bin 7',
          type: 'storage',
          path: 'WH1/B/07',
        },
      ],
      nextPageToken: null,
    }),
}));

vi.mock('@loomtiq/shipping/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/shipping/ui')>()),
  httpShippingApi: () => ({
    readyDispatchesOfStock: (stockKeyId: string) => shipping.readyDispatchesOfStock(stockKeyId),
  }),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const stockRight = { module: 'inventory', menu: 'stock', actions: ['view'] };
const transferRight = { module: 'inventory', menu: 'transfer', actions: ['save'] };
const dispatchRight = { module: 'shipping', menu: 'dispatch', actions: ['view'] };
const sampleLine = inventorySample.lines[1];
if (!sampleLine?.lot) throw new Error('The sample has no loose line with a lot.');

const looseLine: StockLine = {
  ...sampleLine,
  handlingUnit: null,
  status: 'available',
  statusReason: null,
  reserved: { value: '0', unit: sampleLine.onHand.unit },
  availableToPromise: sampleLine.onHand,
};

const movedKeyId = '0199b2a0-7c31-7abc-8def-770000000001';
const movementId = '0199b2a0-7c31-7abc-8def-770000000002';
const lineId = '0199b2a0-7c31-7abc-8def-770000000003';
const dispatchId = '0199b2a0-7c31-7abc-8def-770000000010';
const placePath = 'WH1/B/07';
const onDispatch = 'On dispatch DSP-00012: moving it stops its gate-out';
const couldNotCheck = 'The ready dispatches could not be checked.';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  stock.api = undefined;
  shipping.readyDispatchesOfStock = () => Promise.resolve([]);
  commands.transfer = () => Promise.reject(new Error('The test gave no transfer.'));
});

function moved(): PlaceResult {
  return {
    commandId: movedKeyId,
    movementId,
    lineIds: [lineId],
    lines: [{ lineId, fromStockKeyId: looseLine.stockKeyId, toStockKeyId: movedKeyId }],
  };
}

async function openMove(grants = [stockRight, transferRight, dispatchRight]) {
  session.grants = grants;
  stock.api = new MemoryInventoryReadApi({ ...inventorySample, lines: [looseLine] });
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={['/inventory/stock']}>
        <StockPage />
      </MemoryRouter>
    </UiKitProvider>,
  );
  const table = within(await screen.findByRole('table', { name: 'Stock' }));
  fireEvent.click(table.getByRole('button', { name: /^ITEM-/ }));
  const card = within(await screen.findByRole('region', { name: looseLine.lot?.code ?? '' }));
  fireEvent.click(card.getByRole('button', { name: 'Move' }));
  return within(await screen.findByRole('dialog'));
}

async function choosePlace() {
  const place = within(await screen.findByRole('dialog')).getByRole('combobox', {
    name: 'Move to',
  });
  fireEvent.mouseDown(place);
  fireEvent.click(await screen.findByTitle(placePath));
}

describe('moving stock that may be on a ready dispatch', () => {
  it('#2141 TC1 warns and asks for a second confirmation', async () => {
    shipping.readyDispatchesOfStock = () =>
      Promise.resolve([{ dispatchId, number: 'DSP-00012' }]);
    const transfer = vi.fn(() => Promise.resolve(moved()));
    commands.transfer = transfer;

    const form = await openMove();
    expect(form.getByText(onDispatch)).toBeInTheDocument();
    await choosePlace();
    fireEvent.click(form.getByRole('button', { name: 'Move' }));

    expect(transfer).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm move' }));

    expect(await screen.findByText(`${looseLine.lot?.code} was moved`)).toBeInTheDocument();
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(transfer).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [
          expect.objectContaining({
            quantity: { value: looseLine.onHand.value, unit: looseLine.onHand.unit },
            toLocationId: '0199b2a0-7c31-7abc-8def-770000000004',
          }),
        ],
      }),
    );
  });

  it('#2141 TC4 a second click on Move does not send the move', async () => {
    shipping.readyDispatchesOfStock = () =>
      Promise.resolve([{ dispatchId, number: 'DSP-00012' }]);
    const transfer = vi.fn(() => Promise.resolve(moved()));
    commands.transfer = transfer;

    const form = await openMove();
    await choosePlace();
    const move = form.getByRole('button', { name: 'Move' });
    fireEvent.click(move);
    fireEvent.click(move);

    expect(await screen.findByRole('button', { name: 'Confirm move' })).toBeInTheDocument();
    expect(transfer).not.toHaveBeenCalled();
  });

  it('#2141 TC5 does not read dispatches without the dispatch view', async () => {
    const read = vi.fn(() => Promise.resolve([{ dispatchId, number: 'DSP-00012' }]));
    shipping.readyDispatchesOfStock = read;
    const transfer = vi.fn(() => Promise.resolve(moved()));
    commands.transfer = transfer;

    const form = await openMove([stockRight, transferRight]);
    expect(read).not.toHaveBeenCalled();
    expect(form.queryByText(onDispatch)).toBeNull();
    expect(form.queryByText(couldNotCheck)).toBeNull();
    await choosePlace();
    fireEvent.click(form.getByRole('button', { name: 'Move' }));

    expect(await screen.findByText(`${looseLine.lot?.code} was moved`)).toBeInTheDocument();
    expect(transfer).toHaveBeenCalledTimes(1);
  });

  it('#2141 TC6 names several dispatches in the plural', async () => {
    shipping.readyDispatchesOfStock = () =>
      Promise.resolve([
        { dispatchId, number: 'DSP-00012' },
        { dispatchId: '0199b2a0-7c31-7abc-8def-770000000011', number: 'DSP-00013' },
      ]);

    const form = await openMove();
    expect(
      form.getByText('On dispatches DSP-00012, DSP-00013: moving the stock stops their gate-out'),
    ).toBeInTheDocument();
  });

  it('#2141 TC2 leaves the dialog as today when the line is on no dispatch', async () => {
    const transfer = vi.fn(() => Promise.resolve(moved()));
    commands.transfer = transfer;

    const form = await openMove();
    expect(form.queryByText(/On dispatch/)).toBeNull();
    expect(form.queryByText(couldNotCheck)).toBeNull();
    await choosePlace();
    fireEvent.click(form.getByRole('button', { name: 'Move' }));

    expect(await screen.findByText(`${looseLine.lot?.code} was moved`)).toBeInTheDocument();
    expect(transfer).toHaveBeenCalledTimes(1);
  });

  it('#2141 TC9 pending after 5 s shows could not check', async () => {
    shipping.readyDispatchesOfStock = () => new Promise(() => undefined);
    session.grants = [stockRight, transferRight, dispatchRight];
    stock.api = new MemoryInventoryReadApi({ ...inventorySample, lines: [looseLine] });
    render(
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={['/inventory/stock']}>
          <StockPage />
        </MemoryRouter>
      </UiKitProvider>,
    );
    const table = within(await screen.findByRole('table', { name: 'Stock' }));
    fireEvent.click(table.getByRole('button', { name: /^ITEM-/ }));
    const card = within(await screen.findByRole('region', { name: looseLine.lot?.code ?? '' }));
    vi.useFakeTimers();
    fireEvent.click(card.getByRole('button', { name: 'Move' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByText(couldNotCheck)).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.getByText(couldNotCheck)).toBeInTheDocument();
  });

  it('#2141 TC3 says it could not check and still lets the person move', async () => {
    shipping.readyDispatchesOfStock = () => Promise.reject(new Error('The read failed.'));
    const transfer = vi.fn(() => Promise.resolve(moved()));
    commands.transfer = transfer;

    const form = await openMove();
    expect(form.getByText(couldNotCheck)).toBeInTheDocument();
    expect(form.queryByRole('button', { name: 'Confirm move' })).toBeNull();
    await choosePlace();
    fireEvent.click(form.getByRole('button', { name: 'Move' }));

    expect(await screen.findByText(`${looseLine.lot?.code} was moved`)).toBeInTheDocument();
    expect(transfer).toHaveBeenCalledTimes(1);
  });
});
