import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

/** One lot of the sample's order line, which expects 100. */
function lotOf(code: string, counted: string, place: { toLocationId: string; expiryDate: string }) {
  const { toLocationId, expiryDate } = place;
  return {
    lineId: null,
    purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
    countedQuantity: { value: counted, unit: 'PCS' },
    toLocationId,
    lot: { code, attributes: [], manufactureDate: null, expiryDate },
    units: [],
    discrepancies: [],
  };
}

/** A draft that another client saved with two lots of the order line. */
async function savedTwoLots(counted: [string, string]) {
  const sample = createPurchasingReceivingSample();
  for (const line of sample.expectedReceipt.lines) line.trackedByLot = true;
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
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
      lotOf('LOT-A', counted[0], {
        toLocationId: receivingSampleIds.location,
        expiryDate: '2027-03-01',
      }),
      lotOf('LOT-B', counted[1], {
        toLocationId: receivingSampleIds.otherLocation,
        expiryDate: '2027-04-01',
      }),
    ],
  });
  if (!saved.ok) throw new Error(saved.failure.message);
  const draft = await api.goodsReceipt(saved.receipt.goodsReceiptId);
  if (!draft) throw new Error('The saved draft was not found.');
  return { api, sample, draft };
}

function renderReceiving(api: MemoryPurchasingApi) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen
        api={api}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={false}
        onConfirmed={vi.fn()}
      />
    </UiKitProvider>,
  );
}

/** The receiving page on that draft. */
async function openTwoLots(counted: [string, string]) {
  const { api, draft } = await savedTwoLots(counted);
  const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
  renderReceiving(api);
  await screen.findByLabelText(/^Counted.*Lot 2$/);
  return { save, savedLineIds: draft.lines.map((line) => line.lineId) };
}

describe('receiving an order line counted in two lots', () => {
  it('#2304 TC1 shows a row for each lot', async () => {
    await openTwoLots(['50', '50']);

    expect(screen.getByLabelText(/^Counted.*Lot 1$/)).toHaveValue('50');
    expect(screen.getByLabelText(/^Counted.*Lot 2$/)).toHaveValue('50');
    expect(screen.getByLabelText(/^Lot.*Lot 1$/)).toHaveValue('LOT-A');
    expect(screen.getByLabelText(/^Lot.*Lot 2$/)).toHaveValue('LOT-B');
    expect(screen.getByRole('group', { name: /^Dates of the lot.*Lot 1$/ })).toBeInTheDocument();
    expect(
      screen.getAllByLabelText(/^Expiry date/).map((field) => field.getAttribute('value')),
    ).toEqual(['1 Mar 2027', '1 Apr 2027']);
  });

  it('#2304 TC2 saves both lots when one is changed', async () => {
    const { save, savedLineIds } = await openTwoLots(['50', '50']);

    fireEvent.change(screen.getByLabelText(/^Counted.*Lot 2$/), { target: { value: '49' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]?.[0].lines).toMatchObject([
      {
        lineId: savedLineIds[0],
        countedQuantity: { value: '50' },
        lot: { code: 'LOT-A', expiryDate: '2027-03-01' },
        toLocationId: receivingSampleIds.location,
      },
      {
        lineId: savedLineIds[1],
        countedQuantity: { value: '49' },
        lot: { code: 'LOT-B', expiryDate: '2027-04-01' },
        toLocationId: receivingSampleIds.otherLocation,
      },
    ]);
  });

  it('#2304 TC3 TC6 shows no shortage in the review and confirms two lots that complete the order line', async () => {
    const { save } = await openTwoLots(['50', '50']);

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
    expect(screen.queryByRole('button', { name: /^Add discrepancy/ })).toBeNull();
    expect(await screen.findByText(/^Confirmed as/)).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('#2304 TC4 TC6 shows one shortage in the review and refuses to confirm it unexplained', async () => {
    await openTwoLots(['47', '47']);

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));

    const confirm = await screen.findByRole('button', { name: 'Confirm GRN' });
    expect(screen.getAllByRole('button', { name: /^Add discrepancy/ })).toHaveLength(1);
    fireEvent.click(confirm);
    expect(await screen.findByText(/Record a discrepancy|short discrepancy/)).toBeInTheDocument();
  });
});

describe('receiving a draft with a line that the expected receipt does not name', () => {
  it('#2306 TC1 TC2 names the line from its own purchase order and saves it with the others', async () => {
    const { api, sample, draft } = await savedTwoLots(['50', '50']);
    const [savedLine] = draft.lines;
    const [orderLine] = sample.purchaseOrder.lines;
    if (!savedLine || !orderLine) throw new Error('The sample has no line.');
    const otherOrder = { id: newCommandId(), number: 'PO-0002' };
    const extraLine = {
      ...savedLine,
      lineId: newCommandId(),
      purchaseOrder: otherOrder,
      purchaseOrderLineId: newCommandId(),
    };
    vi.spyOn(api, 'goodsReceipt').mockResolvedValue({
      ...draft,
      lines: [...draft.lines, extraLine],
    });
    const extraOrderLine = { ...orderLine, lineId: extraLine.purchaseOrderLineId, lineNumber: 7 };
    vi.spyOn(api, 'purchaseOrder').mockImplementation((id) =>
      Promise.resolve({
        ...sample.purchaseOrder,
        ...(id === otherOrder.id ? { ...otherOrder, lines: [extraOrderLine] } : {}),
      }),
    );
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);

    expect(await screen.findByLabelText(/^Counted.*line 7,/)).toHaveValue('50');
    fireEvent.change(screen.getByLabelText(/^Counted.*Lot 2$/), { target: { value: '49' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]?.[0].lines).toMatchObject([
      {},
      { countedQuantity: { value: '49' } },
      { lineId: extraLine.lineId, purchaseOrderLineId: extraLine.purchaseOrderLineId },
    ]);
  });
});
