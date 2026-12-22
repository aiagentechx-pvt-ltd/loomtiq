import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocationRow, StockLine } from '@loomtiq/contracts';
import { listLocations } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { sessionGrants } from '../../test/session-grants';
import DispatchPage from './dispatch-page';

const reads = vi.hoisted(() => ({ stock: vi.fn(), createDispatch: vi.fn() }));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => ({ stock: reads.stock }),
  listLocations: vi.fn(),
}));

vi.mock('@loomtiq/shipping/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/shipping/ui')>()),
  httpShippingApi: () => ({
    createDispatch: reads.createDispatch,
    dispatch: () => Promise.resolve(null),
  }),
}));

vi.mock('../../session/session', () =>
  import('../../test/session-grants').then((module) => module.sessionModule),
);

const viewRight = { module: 'shipping', menu: 'dispatch', actions: ['view'] };
const saveRight = { module: 'shipping', menu: 'dispatch', actions: ['view', 'save'] };

const place: LocationRow = {
  id: '0199b2a0-7c31-7abc-8def-770000000001',
  code: 'FG-01',
  name: 'Finished goods',
  type: 'storage',
  path: 'FG-01',
};
const created = {
  commandId: '0199b2a0-7c31-7abc-8def-770000000002',
  dispatchId: '0199b2a0-7c31-7abc-8def-770000000003',
  number: 'DSP-00001',
  passNumber: 'GP-00001',
  passCode: 'dp-0199b2a0-7c31-4abc-8def-000000000001',
};
const looseLine: StockLine = {
  stockKeyId: '0199b2a0-7c31-7abc-8def-770000000004',
  item: { id: '0199b2a0-7c31-7abc-8def-770000000005', code: 'item_1', name: 'Item 1' },
  variant: null,
  location: { id: place.id, code: place.code, type: 'storage', path: place.path },
  status: 'available',
  statusReason: null,
  stateKey: 'available',
  segment: null,
  onHand: { value: '100.000000', unit: 'H87' },
  reserved: null,
  availableToPromise: { value: '100.000000', unit: 'H87' },
  lot: null,
  handlingUnit: null,
  lastMovementAt: '2026-12-01T06:00:00.000Z',
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  sessionGrants.grants = [];
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderAt(path: string) {
  vi.mocked(listLocations).mockResolvedValue({ rows: [place], nextPageToken: null });
  reads.stock.mockResolvedValue({ rows: [looseLine], nextPageToken: null });
  reads.createDispatch.mockResolvedValue({ ok: true, result: created });
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shipping/dispatches/*" element={<DispatchPage />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </UiKitProvider>,
  );
}

const headerValues: Record<string, string> = {
  Customer: 'First Customer',
  'Customer reference': 'CO-1001',
  Vehicle: 'TRK-7781',
  Driver: 'Rahul K',
};

async function fillHeader() {
  for (const [label, value] of Object.entries(headerValues)) {
    await userEvent.type(screen.getByRole('textbox', { name: label }), value);
  }
}

async function choosePlace() {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Finished goods place' }));
  fireEvent.click(await screen.findByTitle('FG-01 Finished goods'));
}

describe('dispatch page', () => {
  it('FGD-T15 TC2 the new dispatch form reads storage and staging places, then the available stock of the chosen place', async () => {
    sessionGrants.grants = [saveRight];
    renderAt('/shipping/dispatches/new');

    await choosePlace();

    expect(
      await screen.findByRole('textbox', { name: 'Quantity to take of item_1' }),
    ).toBeDefined();
    expect(listLocations).toHaveBeenCalledWith(fetch, { type: 'storage,staging', pageSize: 500 });
    expect(reads.stock).toHaveBeenCalledWith({
      locationId: place.id,
      status: 'available',
      pageSize: 500,
    });
  });

  it('FGD-T15 TC3 a created dispatch opens its documents at /shipping/dispatches/<id>', async () => {
    sessionGrants.grants = [saveRight];
    renderAt('/shipping/dispatches/new');
    await fillHeader();
    await choosePlace();
    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Quantity to take of item_1' }),
      '10',
    );

    await userEvent.click(await screen.findByRole('button', { name: /Create dispatch$/ }));

    await vi.waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe(
        `/shipping/dispatches/${created.dispatchId}`,
      );
    });
  });

  it('FGD-T15 TC2 a user who may only view dispatches is refused the new dispatch form', async () => {
    sessionGrants.grants = [viewRight];
    renderAt('/shipping/dispatches/new');

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    expect(listLocations).not.toHaveBeenCalled();
  });
});
