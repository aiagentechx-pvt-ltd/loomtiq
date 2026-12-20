import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPurchasingReceivingSample,
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
} from '@loomtiq/purchasing/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

function renderReceiving(api: MemoryPurchasingApi, timeZone = 'UTC') {
  const reasonOptions = receivingSampleReasons;
  render(
    <UiKitProvider colorScheme="light" timeZone={timeZone}>
      <ReceivingScreen
        canApprove={false}
        onConfirmed={vi.fn()}
        reasonOptions={reasonOptions}
        locations={receivingSampleLocations}
        defaultLocationId={receivingSampleIds.location}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        api={api}
      />
    </UiKitProvider>,
  );
}

function newApi() {
  return new MemoryPurchasingApi({
    currentUserId: receivingSamplePeople.counter.id,
    sample: createPurchasingReceivingSample(),
  });
}

function draftCommand() {
  return {
    commandId: newCommandId(),
    supplierId: receivingSampleIds.supplier,
    expectedReceiptId: receivingSampleIds.expectedReceipt,
    deliveryNoteRef: null,
    vehicleRef: null,
    goodsReceiptId: null,
    expectedVersion: null,
    photoFileIds: [],
    lines: [
      {
        lineId: null,
        purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
        countedQuantity: { value: '100.000', unit: 'PCS' },
        toLocationId: receivingSampleIds.location,
        lot: null,
        units: [],
        discrepancies: [],
      },
    ],
  };
}

describe('receiving header', () => {
  it('RCV-U2 TC1 TC5 names the receipt and its supplier in one heading, with the number in the crumb', async () => {
    renderReceiving(newApi());

    const heading = await screen.findByRole('heading', { name: /^ER-\S+ · First Supplier$/ });
    expect(screen.getAllByRole('heading', { level: 1 })).toEqual([heading]);
    const number = (heading.textContent ?? '').split(' · ')[0] ?? '';
    expect(screen.getByRole('navigation', { name: /breadcrumb/i })).toHaveTextContent(number);
  });

  it('RCV-U2 TC1 says Not numbered yet before the receipt has a number', async () => {
    const sample = createPurchasingReceivingSample();
    sample.expectedReceipt = { ...sample.expectedReceipt, number: null };
    renderReceiving(
      new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Not numbered yet · First Supplier' }),
    ).toBeInTheDocument();
  });

  it('RCV-U2 TC2 TC3 shows the order and the exact expected total under the title', async () => {
    renderReceiving(newApi());

    await screen.findByRole('heading', { level: 1 });
    expect(await screen.findByText(/^PO-0001 · .* expected$/)).toBeInTheDocument();
  });

  it('RCV-U2 TC4 reads Not saved yet, then Saved with the time after a save', async () => {
    renderReceiving(newApi());

    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText(/^Saved \d{2}:\d{2}$/)).toBeInTheDocument();
    expect(screen.queryByText('Not saved yet')).toBeNull();
  });

  it('RCV-U2 TC4 reads Draft started with the time of an open draft', async () => {
    const api = newApi();
    const saved = await api.saveGoodsReceiptDraft(draftCommand());
    if (!saved.ok) throw new Error(saved.failure.message);
    renderReceiving(api, 'Asia/Kolkata');

    expect(await screen.findByText('Draft started 13:30')).toBeInTheDocument();
  });

  it('RCV-U2 TC4 keeps Not saved yet when the save is refused', async () => {
    const api = newApi();
    vi.spyOn(api, 'saveGoodsReceiptDraft').mockResolvedValue({
      ok: false,
      failure: { code: 'WRITE-001', message: 'The save was refused.' },
    });
    renderReceiving(api);

    await screen.findByText('Not saved yet');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      expect(screen.getByText('The save was refused.')).toBeInTheDocument();
    });
    expect(screen.getByText('Not saved yet')).toBeInTheDocument();
  });

  it('RCV-U2 TC4 a refused confirm still stamps the save', async () => {
    const api = newApi();
    vi.spyOn(api, 'confirmGoodsReceipt').mockResolvedValue({
      ok: false,
      failure: { code: 'WRITE-001', message: 'The confirm was refused.' },
    });
    renderReceiving(api);

    await screen.findByText('Not saved yet');
    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));

    expect(await screen.findByText('The confirm was refused.')).toBeInTheDocument();
    expect(screen.getByText(/^Saved \d{2}:\d{2}$/)).toBeInTheDocument();
  });

  it('RCV-U2 TC4 a discarded draft reads Not saved yet', async () => {
    const api = newApi();
    const saved = await api.saveGoodsReceiptDraft(draftCommand());
    if (!saved.ok) throw new Error(saved.failure.message);
    renderReceiving(api);

    await screen.findByText('Draft started 08:00');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: 'Wrong load' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
    expect(screen.queryByText(/^Draft started/)).toBeNull();
  });
});
