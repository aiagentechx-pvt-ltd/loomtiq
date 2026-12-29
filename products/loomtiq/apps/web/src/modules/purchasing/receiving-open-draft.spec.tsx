import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentHistoryRow } from '@loomtiq/contracts';
import {
  createPurchasingReceivingSample,
  MemoryDocumentHistoryApi,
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

const historyRow = (id: string, fieldName: string): DocumentHistoryRow => ({
  id,
  changeSetId: '0199b2a0-7c31-7abc-8def-0000000001a0',
  occurredAt: '2026-12-01T10:00:00.000000Z',
  actorType: 'user',
  actorLabel: 'First Clerk',
  action: 'update',
  fieldName,
  before: null,
  after: 'draft',
});

describe('history on the receiving screen', () => {
  function renderWithHistory(
    api: MemoryPurchasingApi,
    goodsReceiptId: string | undefined,
    namedByPage: boolean,
  ) {
    const historyApi = new MemoryDocumentHistoryApi({
      [receivingSampleIds.expectedReceipt]: [
        historyRow('0199b2a0-7c31-7abc-8def-0000000001b1', 'status'),
      ],
      ...(goodsReceiptId === undefined
        ? {}
        : { [goodsReceiptId]: [historyRow('0199b2a0-7c31-7abc-8def-0000000001b2', 'line_count')] }),
    });
    return render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <ReceivingScreen
          {...screenProps}
          api={api}
          onConfirmed={vi.fn()}
          historyApi={historyApi}
          historyGoodsReceiptId={namedByPage ? goodsReceiptId : undefined}
        />
      </UiKitProvider>,
    );
  }

  it('INS-T08 TC2 shows the expected receipt history and the open draft history', async () => {
    const api = newApi();
    const draftId = await saveOpenDraft(api);
    renderWithHistory(api, draftId, false);

    expect(
      await screen.findByRole('heading', { name: 'Expected receipt history' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Goods receipt history' }),
    ).toBeInTheDocument();
    expect(await screen.findAllByRole('table', { name: 'History' })).toHaveLength(2);
  });

  it('INS-T08 TC3 shows the goods receipt history of a received delivery only when the page names it', async () => {
    const sample = createPurchasingReceivingSample();
    sample.expectedReceipt.status = 'received';
    const goodsReceiptId = '0199b2a0-7c31-7abc-8def-0000000001c1';
    const { unmount } = renderWithHistory(newApi(sample), goodsReceiptId, true);

    expect(
      await screen.findByRole('heading', { name: 'Goods receipt history' }),
    ).toBeInTheDocument();
    expect(await screen.findAllByRole('table', { name: 'History' })).toHaveLength(2);
    unmount();

    renderWithHistory(newApi(sample), goodsReceiptId, false);

    expect(
      await screen.findByRole('heading', { name: 'Expected receipt history' }),
    ).toBeInTheDocument();
    expect(await screen.findAllByRole('table', { name: 'History' })).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Goods receipt history' })).toBeNull();
  });

  it('#2392 TC3 words the discrepancies that a save removed or changed', async () => {
    const goodsReceiptId = '0199b2a0-7c31-7abc-8def-0000000001c2';
    const removed = {
      orderNumber: 'PO-0001',
      orderLineNumber: 2,
      kind: 'damaged',
      quantity: { value: '2', unit: 'KG' },
      reasonCode: 'broken',
      disposition: 'return',
    };
    const row = historyRow('0199b2a0-7c31-7abc-8def-0000000001b3', 'removed_discrepancies');
    const historyApi = new MemoryDocumentHistoryApi({
      [goodsReceiptId]: [
        { ...row, after: JSON.stringify([removed]) },
        {
          ...row,
          id: '0199b2a0-7c31-7abc-8def-0000000001b4',
          fieldName: 'removed_discrepancies_2',
          after: JSON.stringify([{ ...removed, orderLineNumber: 3 }]),
        },
      ],
    });
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <ReceivingScreen
          {...screenProps}
          api={newApi()}
          onConfirmed={vi.fn()}
          historyApi={historyApi}
          historyGoodsReceiptId={goodsReceiptId}
        />
      </UiKitProvider>,
    );

    expect(await screen.findAllByText('Discrepancies removed or changed')).toHaveLength(2);
    expect(
      screen.getByText('PO-0001, line 2: Damaged · 2 KG · Return (broken)'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('PO-0001, line 3: Damaged · 2 KG · Return (broken)'),
    ).toBeInTheDocument();
  });
});
