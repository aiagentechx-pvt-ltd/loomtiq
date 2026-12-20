import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  type ReceivingScreenProps,
} from '@loomtiq/purchasing/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

function renderReceiving(api: MemoryPurchasingApi) {
  const props: ReceivingScreenProps = {
    api,
    expectedReceiptId: receivingSampleIds.expectedReceipt,
    defaultLocationId: receivingSampleIds.location,
    locations: receivingSampleLocations,
    reasonOptions: receivingSampleReasons,
    canApprove: false,
    onConfirmed: vi.fn(),
  };
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen {...props} />
    </UiKitProvider>,
  );
}

function newApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

async function saveOpenDraft(api: MemoryPurchasingApi) {
  const saved = await api.saveGoodsReceiptDraft({
    commandId: newCommandId(),
    supplierId: receivingSampleIds.supplier,
    expectedReceiptId: receivingSampleIds.expectedReceipt,
    deliveryNoteRef: 'DOC-0001',
    vehicleRef: 'VEH-0001',
    goodsReceiptId: null,
    expectedVersion: null,
    photoFileIds: [],
    lines: [
      {
        lineId: null,
        purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
        countedQuantity: { value: '100.000', unit: 'PCS' },
        toLocationId: receivingSampleIds.location,
        lot: { code: 'LOT-SAVED', attributes: [] },
        units: [],
        discrepancies: [],
      },
    ],
  });
  if (!saved.ok) throw new Error(saved.failure.message);
}

async function packageTable() {
  return screen.findByRole('table', { name: 'Packages' });
}

describe('packages section on the receiving screen', () => {
  it('RCV-T15 TC1 lists the five declared packages with the under weight and its reason', async () => {
    const api = newApi();
    await saveOpenDraft(api);
    renderReceiving(api);

    const table = await packageTable();
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    const underRow = within(table).getByRole('row', { name: /PKG-000002/ });
    expect(underRow).toHaveTextContent('−0.8 kg (−2.6%)');
    expect(underRow).toHaveTextContent('Moisture');
    expect(underRow).toHaveTextContent('Under');
    expect(screen.getByText('1 package needs a reason')).toBeInTheDocument();
  });

  it('RCV-T15 TC2 shows only the over and under rows under the beyond tolerance filter', async () => {
    const api = newApi();
    await saveOpenDraft(api);
    renderReceiving(api);
    await packageTable();

    fireEvent.click(screen.getByRole('tab', { name: /Beyond tolerance/ }));

    const rows = within(await packageTable()).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('PKG-000002');
    expect(rows[2]).toHaveTextContent('PKG-000003');
  });

  it('RCV-T15 TC3 shows the hint and no table before a draft exists', async () => {
    renderReceiving(newApi());

    expect(await screen.findByText('Start unloading to weigh packages')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Packages' })).toBeNull();
  });

  it('RCV-T15 TC4 keeps the rows, with no warning, after the receipt is confirmed', async () => {
    const api = newApi();
    await saveOpenDraft(api);
    renderReceiving(api);
    await packageTable();

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));

    await waitFor(() => {
      expect(screen.getByText(/Confirmed as GRN-/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back to receiving' }));
    const table = await packageTable();
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    expect(screen.queryByText('1 package needs a reason')).toBeNull();
    expect(within(table).queryByRole('textbox')).toBeNull();
  });
});
