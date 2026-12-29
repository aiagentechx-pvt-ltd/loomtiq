// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaceResult, ReturnFromProductionCommand, StockLine } from '@loomtiq/contracts';
import {
  inventorySample,
  MemoryInventoryReadApi,
  MovementList,
  type MovementListActions,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const sampleLine = inventorySample.lines[1];
if (!sampleLine?.lot) throw new Error('The sample has no loose line with a lot.');

const looseLine: StockLine = {
  ...sampleLine,
  handlingUnit: null,
  status: 'available',
  statusReason: null,
};

const productionLine: StockLine = {
  ...looseLine,
  location: {
    ...looseLine.location,
    type: 'production',
    code: 'FL-1',
    path: 'Floor / FL-1',
  },
};

const bin = {
  id: '0199b2a0-7c31-7abc-8def-770000000004',
  path: 'WH1/B/07',
};

const moved: PlaceResult = {
  commandId: '0199b2a0-7c31-7abc-8def-770000000001',
  movementId: '0199b2a0-7c31-7abc-8def-770000000002',
  lineIds: ['0199b2a0-7c31-7abc-8def-770000000003'],
  lines: [
    {
      lineId: '0199b2a0-7c31-7abc-8def-770000000003',
      fromStockKeyId: productionLine.stockKeyId,
      toStockKeyId: '0199b2a0-7c31-7abc-8def-770000000001',
    },
  ],
};

afterEach(cleanup);

function actionsOf(
  line: StockLine,
  overrides: Partial<MovementListActions> = {},
): { api: MemoryInventoryReadApi; actions: MovementListActions } {
  const api = new MemoryInventoryReadApi({ ...inventorySample, lines: [line] });
  const actions: MovementListActions = {
    commands: {
      transfer: () => Promise.resolve(moved),
      changeStatus: () => Promise.reject(new Error('The test changes no status.')),
      returnFromProduction: () => Promise.resolve(moved),
    },
    unitCommands: {
      transferUnits: () => Promise.reject(new Error('The test moves no unit.')),
      changeUnitStatus: () => Promise.reject(new Error('The test changes no unit.')),
      returnUnitsFromProduction: () => Promise.reject(new Error('The test returns no unit.')),
    },
    findPlaces: () =>
      Promise.resolve({
        rows: [{ value: bin.id, label: bin.path }],
        nextPageToken: null,
      }),
    canTransfer: true,
    canReturn: true,
    onOpenCounts: () => undefined,
    onFilterChange: () => undefined,
    ...overrides,
  };
  return { api, actions };
}

function renderActions(line: StockLine, overrides: Partial<MovementListActions> = {}) {
  const built = actionsOf(line, overrides);
  render(
    <UiKitProvider timeZone="UTC">
      <MovementList
        api={built.api}
        movementHref={(movementId) => `/inventory/movement/${movementId}`}
        actions={built.actions}
      />
    </UiKitProvider>,
  );
  return built;
}

async function findAndChoose(code: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Find stock' }), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  fireEvent.click(await screen.findByRole('button', { name: code }));
}

describe('starting a movement from the list', () => {
  it('#1829 TC1 starts a transfer', async () => {
    renderActions(looseLine);
    await screen.findByRole('table', { name: 'Stock movements' });

    fireEvent.click(screen.getByRole('button', { name: 'Bin transfer' }));
    await findAndChoose(looseLine.lot?.code ?? '');

    expect(
      await screen.findByRole('dialog', { name: `Move ${looseLine.lot?.code}` }),
    ).toBeInTheDocument();
  });

  it('#1829 TC2 returns stock from production', async () => {
    const returnFromProduction = vi.fn((_command: ReturnFromProductionCommand) =>
      Promise.resolve(moved),
    );
    renderActions(productionLine, {
      commands: {
        transfer: () => Promise.resolve(moved),
        changeStatus: () => Promise.reject(new Error('The test changes no status.')),
        returnFromProduction,
      },
    });
    await screen.findByRole('table', { name: 'Stock movements' });

    fireEvent.click(screen.getByRole('button', { name: 'Return' }));
    await findAndChoose(productionLine.lot?.code ?? '');
    const dialog = within(await screen.findByRole('dialog'));
    const place = dialog.getByRole('combobox', { name: 'Return to' });
    fireEvent.mouseDown(place);
    fireEvent.click(await screen.findByTitle(bin.path));
    fireEvent.click(dialog.getByRole('button', { name: 'Return' }));

    expect(await screen.findByText(`${productionLine.lot?.code} was returned`)).toBeInTheDocument();
    expect(returnFromProduction).toHaveBeenCalledTimes(1);
    expect(returnFromProduction.mock.calls[0]?.[0].lines).toEqual([
      {
        stockKeyId: productionLine.stockKeyId,
        quantity: { value: productionLine.onHand.value, unit: productionLine.onHand.unit },
        toLocationId: bin.id,
      },
    ]);
  });

  it('#1829 TC3 says what waits', async () => {
    renderActions(looseLine);
    await screen.findByRole('table', { name: 'Stock movements' });

    for (const name of ['Disposal', 'Adjustment', 'Customer-order transfer', 'Needs my approval']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByText('Disposal is not built yet')).toBeInTheDocument();
    expect(screen.getByText('Adjustment is not built yet')).toBeInTheDocument();
    expect(screen.getByText('Customer-order transfer is not built yet')).toBeInTheDocument();
    expect(screen.getByText('Approvals are not built yet')).toBeInTheDocument();
  });

  it('#1829 TC4 filters the list', async () => {
    const onFilterChange = vi.fn();
    renderActions(looseLine, { onFilterChange });
    const table = await screen.findByRole('table', { name: 'Stock movements' });
    expect(within(table).getAllByRole('row')).toHaveLength(4);

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Type' }));
    fireEvent.click(await screen.findByTitle('Received'));

    const filtered = await screen.findByRole('table', { name: 'Stock movements' });
    expect(within(filtered).getByText('RN-901')).toBeInTheDocument();
    expect(within(filtered).queryByText('Moved')).toBeNull();

    const date = screen.getByLabelText(/Date/);
    await userEvent.click(date);
    await userEvent.clear(date);
    await userEvent.type(date, '2026-11-01');
    await userEvent.keyboard('{Enter}');

    const dated = await screen.findByRole('table', { name: 'Stock movements' });
    expect(within(dated).getByText('RN-901')).toBeInTheDocument();
    expect(within(dated).queryByText('Moved')).toBeNull();
    expect(onFilterChange).toHaveBeenLastCalledWith({
      movementType: 'receipt',
      from: '2026-11-01',
      to: '2026-11-01',
    });
  });

  it('#1829 TC5 opens the counts', async () => {
    const onOpenCounts = vi.fn();
    renderActions(looseLine, { onOpenCounts });
    await screen.findByRole('table', { name: 'Stock movements' });

    fireEvent.click(screen.getByRole('button', { name: 'Cycle count' }));

    expect(onOpenCounts).toHaveBeenCalledTimes(1);
  });
});
