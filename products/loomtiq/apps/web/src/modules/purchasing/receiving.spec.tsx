import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { purchasingCommandErrors, purchasingMessages } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  type PurchasingReceivingApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

function renderReceiving(
  api: PurchasingReceivingApi,
  options: {
    canApprove?: boolean;
    onConfirmed?: (goodsReceiptId: string) => void;
    colorScheme?: UiKitProviderProps['colorScheme'];
    expectedReceiptId?: string;
  } = {},
) {
  const onConfirmed = options.onConfirmed ?? vi.fn();
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <ReceivingScreen
        api={api}
        expectedReceiptId={options.expectedReceiptId ?? receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={options.canApprove ?? false}
        onConfirmed={onConfirmed}
      />
    </UiKitProvider>,
  );
  return { ...view, onConfirmed };
}

async function waitReady() {
  expect(await screen.findByRole('heading', { name: /^ER-\S+ · / })).toBeInTheDocument();
}

/** The two clicks that confirm: Review & confirm GRN saves and opens the review, then Confirm GRN. */
async function reviewAndConfirm() {
  fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
}

function statusTexts(): string {
  return screen
    .getAllByRole('status')
    .map((notice) => notice.textContent ?? '')
    .join(' ');
}

function countedInput() {
  return screen.getByLabelText(/^Counted/);
}

async function choose(selectName: string, optionLabel: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: selectName }));
  const matches = await screen.findAllByTitle(optionLabel);
  const option = matches.at(-1);
  if (!option) {
    throw new Error(`No option titled ${optionLabel}.`);
  }
  fireEvent.click(option);
}

describe('receiving screen', () => {
  it('PUR-T01b TC1 RCV-U7 TC4 counts equal to expected, confirms, shows the number and reduces open quantity', async () => {
    const api = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    const { onConfirmed } = renderReceiving(api);
    await waitReady();

    await reviewAndConfirm();

    await waitFor(() => {
      expect(statusTexts()).toMatch(/Confirmed as GRN-/);
    });
    expect(onConfirmed).toHaveBeenCalledTimes(1);

    const order = await api.purchaseOrder(receivingSampleIds.purchaseOrder);
    expect(order?.lines[0]?.openQuantity).toEqual({ value: '0.000', unit: 'PCS' });
    expect(order?.lines[0]?.receivedQuantity).toEqual({ value: '100.000', unit: 'PCS' });
  });

  it('PUR-T01b TC2 shows a short count difference as a decimal string with its unit', async () => {
    const api = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    renderReceiving(api);
    await waitReady();

    fireEvent.change(countedInput(), { target: { value: '96.500' } });

    expect(screen.getByText(/3\.5 PCS/)).toBeInTheDocument();
  });

  it('PUR-T01b TC3 keeps a short discrepancy after save draft and reload', async () => {
    const api = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    renderReceiving(api);
    await waitReady();

    fireEvent.change(countedInput(), { target: { value: '96.500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add discrepancy' }));
    // Kind defaults to Short.
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: '3.500' } });
    await choose('Disposition', 'Claim');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(screen.getByText(/Short · 3.5 PCS · Claim/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(screen.getByText(/Short · 3.5 PCS · Claim/)).toBeInTheDocument();
    });
  });

  it('PUR-T01b TC4 refuses accept for damaged on the form and does not save', async () => {
    const api = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await waitReady();

    fireEvent.click(screen.getByRole('button', { name: 'Add discrepancy' }));
    await choose('Kind', 'Damaged');
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: '1' } });
    await choose('Disposition', 'Accept');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(
      await screen.findByText(purchasingMessages.unpostedCannotBeAccepted),
    ).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('PUR-T01b TC5 RCV-U7 TC5 #2399 TC3 marks ten percent over as needing approval and blocks the counter', async () => {
    const api = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    renderReceiving(api);
    await waitReady();

    fireEvent.change(countedInput(), { target: { value: '110.000' } });
    expect(screen.getByText('Over')).toBeInTheDocument();
    expect(screen.getByText('Needs approval')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add discrepancy' }));
    await choose('Kind', 'Excess');
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: '10.000' } });
    await choose('Disposition', 'Accept');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await reviewAndConfirm();
    expect(
      await screen.findByText(
        `${purchasingCommandErrors.approvalRequired.message} (the count: 110 PCS counted, 100 PCS open on the order line)`,
      ),
    ).toBeInTheDocument();

    const order = await api.purchaseOrder(receivingSampleIds.purchaseOrder);
    expect(order?.lines[0]?.openQuantity.value).toBe('100.000');
  });

  it('PUR-T01b TC6 RCV-U7 TC5 lets another approver confirm and refuses a user without approve', async () => {
    const counterApi = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    const saved = await counterApi.saveGoodsReceiptDraft({
      commandId: '0199b2a0-7c31-7abc-8def-000000000070',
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
          countedQuantity: { value: '110.000', unit: 'PCS' },
          toLocationId: receivingSampleIds.location,
          lot: null,
          units: [],
          discrepancies: [
            {
              kind: 'excess',
              quantity: { value: '10.000', unit: 'PCS' },
              reasonCode: 'short_delivery',
              disposition: 'accept',
              note: null,
              photoFileIds: [],
            },
          ],
        },
      ],
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) {
      return;
    }

    const denied = await counterApi
      .withActor(receivingSamplePeople.approver.id, false)
      .confirmGoodsReceipt({
        commandId: '0199b2a0-7c31-7abc-8def-000000000071',
        businessDate: '2026-12-01',
        goodsReceiptId: saved.receipt.goodsReceiptId,
        expectedVersion: saved.receipt.version,
      });
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.failure.code).toBe(purchasingCommandErrors.approvalRequired.code);
    }

    const approved = await counterApi
      .withActor(receivingSamplePeople.approver.id, true)
      .confirmGoodsReceipt({
        commandId: '0199b2a0-7c31-7abc-8def-000000000072',
        businessDate: '2026-12-01',
        goodsReceiptId: saved.receipt.goodsReceiptId,
        expectedVersion: saved.receipt.version,
      });
    expect(approved.ok).toBe(true);
  });

  it('PUR-T01b TC7 confirms once when Confirm GRN is pressed twice with one command id', async () => {
    const api = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    renderReceiving(api);
    await waitReady();

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    const confirm = await screen.findByRole('button', { name: 'Confirm GRN' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(statusTexts()).toMatch(/Confirmed as GRN-/);
    });

    const order = await api.purchaseOrder(receivingSampleIds.purchaseOrder);
    expect(order?.lines[0]?.receivedQuantity).toEqual({ value: '100.000', unit: 'PCS' });
    expect(order?.lines[0]?.openQuantity).toEqual({ value: '0.000', unit: 'PCS' });
  });

  it('PUR-T01b TC8 shows error when the load throws and not found when missing', async () => {
    const throwing: PurchasingReceivingApi = {
      expectedReceipt: () => Promise.reject(new Error('offline')),
      purchaseOrder: () => Promise.resolve(null),
      goodsReceipt: () => Promise.resolve(null),
      waitingStatus: () => Promise.reject(new Error('unused')),
      saveGoodsReceiptDraft: () => Promise.reject(new Error('unused')),
      confirmGoodsReceipt: () => Promise.reject(new Error('unused')),
      discardGoodsReceiptDraft: () => Promise.reject(new Error('unused')),
      recordUnloading: () => Promise.reject(new Error('unused')),
      uploadPhoto: () => Promise.reject(new Error('unused')),
      receivedPackages: () => Promise.reject(new Error('unused')),
      packageWeightReasons: () => Promise.reject(new Error('unused')),
      recordPackageWeight: () => Promise.reject(new Error('unused')),
      packageIssueReasons: () => Promise.reject(new Error('unused')),
      flagPackageIssue: () => Promise.reject(new Error('unused')),
    };
    renderReceiving(throwing);
    expect(
      await screen.findByText('The expected receipt could not be loaded.'),
    ).toBeInTheDocument();

    cleanup();
    const missing = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    renderReceiving(missing, {
      expectedReceiptId: '0199b2a0-7c31-7abc-8def-990000000001',
    });
    expect(await screen.findByText('That expected receipt was not found.')).toBeInTheDocument();
  });

  it('PUR-T01b TC9 asks before discard and marks the draft discarded', async () => {
    const api = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await waitReady();

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(save).toHaveBeenCalled();
    });
    const saved = await save.mock.results[0]?.value;
    expect(saved?.ok).toBe(true);
    if (!saved?.ok) {
      return;
    }

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Wrong truck' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

    await waitFor(async () => {
      const draft = await api.goodsReceipt(saved.receipt.goodsReceiptId);
      expect(draft?.status).toBe('discarded');
    });
  });

  it.each(['light', 'dark'] as const)(
    'PUR-T01b TC10 has no axe violations in the %s scheme with the discrepancy form open',
    async (scheme) => {
      const api = new MemoryPurchasingApi({
        currentUserId: receivingSamplePeople.counter.id,
      });
      const { container } = renderReceiving(api, { colorScheme: scheme });
      await waitReady();

      fireEvent.click(screen.getByRole('button', { name: 'Show declared units' }));
      fireEvent.click(screen.getByRole('button', { name: 'Add discrepancy' }));
      await screen.findByRole('dialog');

      const result = await axe.run(container, { resultTypes: ['violations'] });
      expect(result.violations).toEqual([]);
    },
  );

  it('#89 TC4 RCV-U1 TC2 TC8 shows the six steps and has no axe violations', async () => {
    const api = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    const { container } = renderReceiving(api);
    await waitReady();

    const steps = within(screen.getByRole('navigation', { name: 'Receiving progress' }));
    await waitFor(() => {
      expect(steps.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        'Done1 · Gate in',
        'Waiting2 · Dimensions',
        'Current3 · Unload & scan',
        'Waiting4 · Resolve discrepancies',
        'Waiting5 · Confirm GRN',
        'Waiting6 · Putaway',
      ]);
    });
    expect(steps.getByText('Unload & scan')).toHaveAttribute('aria-current', 'step');
    const result = await axe.run(container, { resultTypes: ['violations'] });
    expect(result.violations).toEqual([]);
  });
});

describe('receiving screen business date', () => {
  /** A day other than the branch's business date, as a device with a wrong clock would show. */
  const browserClock = new Date('2026-12-20T09:00:00Z');

  afterEach(() => {
    vi.useRealTimers();
  });

  it('#20 TC5 sends no business date when the browser clock shows another day', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await waitReady();

    vi.useFakeTimers({ toFake: ['Date'], now: browserClock });
    await reviewAndConfirm();

    await waitFor(() => {
      expect(statusTexts()).toMatch(/Confirmed as GRN-/);
    });
    // The save that opens the review is the only one: the confirm finds nothing unsaved. It carries no browser day.
    expect(save).toHaveBeenCalledTimes(1);
    for (const [command] of save.mock.calls) {
      expect(command).not.toHaveProperty('businessDate');
    }
  });
});
