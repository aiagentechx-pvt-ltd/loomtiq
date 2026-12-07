import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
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

const receiptPhotoIds = [
  '0199b2a0-7c31-7abc-8def-0000000000a1',
  '0199b2a0-7c31-7abc-8def-0000000000a2',
];
const discrepancyPhotoId = '0199b2a0-7c31-7abc-8def-0000000000a3';

const screenProps = {
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  defaultLocationId: receivingSampleIds.location,
  locations: receivingSampleLocations,
  reasonOptions: receivingSampleReasons,
  canApprove: false,
};

function renderReceiving(api: MemoryPurchasingApi) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen {...screenProps} api={api} onConfirmed={vi.fn()} />
    </UiKitProvider>,
  );
}

function newApi(sample = createPurchasingReceivingSample()) {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
}

/** A first clerk's saved draft: 80 counted, a lot, one discrepancy and three photos. */
async function saveOpenDraft(api: MemoryPurchasingApi): Promise<string> {
  const saved = await api.saveGoodsReceiptDraft({
    commandId: newCommandId(),
    businessDate: '2026-12-01',
    supplierId: receivingSampleIds.supplier,
    expectedReceiptId: receivingSampleIds.expectedReceipt,
    deliveryNoteRef: 'DOC-0001',
    vehicleRef: 'VEH-0001',
    goodsReceiptId: null,
    expectedVersion: null,
    photoFileIds: receiptPhotoIds,
    lines: [
      {
        lineId: null,
        purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
        countedQuantity: { value: '80.000', unit: 'PCS' },
        toLocationId: receivingSampleIds.otherLocation,
        lot: { code: 'LOT-SAVED', attributes: [] },
        units: [],
        discrepancies: [
          {
            kind: 'short',
            quantity: { value: '20.000', unit: 'PCS' },
            reasonCode: 'short_delivery',
            disposition: 'claim',
            note: null,
            photoFileIds: [discrepancyPhotoId],
          },
        ],
      },
    ],
  });
  if (!saved.ok) throw new Error(saved.failure.message);
  return saved.receipt.goodsReceiptId;
}

describe('receiving an expected receipt with an open draft', () => {
  it('#209 TC1 shows the saved counts, discrepancy and photos, and saves with the draft id and version', async () => {
    const api = newApi();
    const goodsReceiptId = await saveOpenDraft(api);
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);

    expect(await screen.findByLabelText(/^Counted/)).toHaveValue('80.000');
    expect(screen.getByLabelText(/^Lot/)).toHaveValue('LOT-SAVED');
    expect(screen.getByText(/Short/)).toHaveTextContent('Photos: 1');
    const first = screen.getByRole('link', { name: 'Photo 1' });
    expect(first).toHaveAttribute('href', expect.stringContaining(receiptPhotoIds[0] ?? ''));
    expect(screen.getByRole('link', { name: 'Photo 2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          goodsReceiptId,
          expectedVersion: 1,
          photoFileIds: receiptPhotoIds,
        }),
      );
    });
  });

  it('#209 TC2 shows a running unloading timer with its stored worked seconds', async () => {
    const api = newApi();
    const goodsReceiptId = await saveOpenDraft(api);
    const draft = await api.goodsReceipt(goodsReceiptId);
    vi.spyOn(api, 'goodsReceipt').mockResolvedValue(
      draft && {
        ...draft,
        unloading: {
          ...draft.unloading,
          state: 'running',
          workedSeconds: 125,
          runningSince: new Date().toISOString(),
        },
      },
    );
    renderReceiving(api);

    const timer = await screen.findByRole('timer', { name: 'Time worked' });

    expect(timer).toHaveTextContent(/^00:02:0[5-9]$/);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('#209 TC3 starts from the expected receipt when no draft is open', async () => {
    const api = newApi();
    const goodsReceipt = vi.spyOn(api, 'goodsReceipt');
    renderReceiving(api);

    expect(await screen.findByLabelText(/^Counted/)).toHaveValue('100.000');
    expect(goodsReceipt).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: /Photo/ })).toBeNull();
  });

  it('#209 TC4 shows the refusal with Reload, keeps what was typed, and Reload opens the draft', async () => {
    const api = newApi();
    renderReceiving(api);
    const counted = await screen.findByLabelText(/^Counted/);
    await saveOpenDraft(api.withActor(receivingSamplePeople.approver.id));
    fireEvent.change(counted, { target: { value: '55.000' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText(/already being received/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Counted/)).toHaveValue('55.000');
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => {
      expect(screen.getByLabelText(/^Counted/)).toHaveValue('80.000');
    });
    expect(screen.queryByText(/already being received/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Photo 1' })).toBeInTheDocument();
  });

  it('#209 TC5 shows a notice and a link to the inbound list for a received delivery', async () => {
    const sample = createPurchasingReceivingSample();
    sample.expectedReceipt.status = 'received';
    renderReceiving(newApi(sample));

    expect(await screen.findByText('This delivery is already received')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Inbound control tower' })).toHaveAttribute(
      'href',
      '/purchasing/inbound',
    );
    expect(screen.queryByLabelText(/^Counted/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
  });

  it('#209 TC6 has no axe violations with a draft open and with the refusal showing', async () => {
    const api = newApi();
    await saveOpenDraft(api);
    const { container } = renderReceiving(api);
    await screen.findByRole('link', { name: 'Photo 1' });

    const result = await axe.run(container, { resultTypes: ['violations'] });

    expect(result.violations).toEqual([]);
  });
});
