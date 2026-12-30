import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  type ReceivingScreenProps,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

function renderReceiving(api: MemoryPurchasingApi, view?: ReceivingScreenProps['view']) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen
        api={api}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove
        onConfirmed={vi.fn()}
        view={view}
      />
    </UiKitProvider>,
  );
}

/** Clerk A's saved draft, 10 over what was expected, which needs someone else's approval. */
async function clerkSavesBeyondTolerance() {
  const clerkApi = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  const pieces = (value: string) => ({ value, unit: 'PCS' });
  const excess = {
    kind: 'excess' as const,
    quantity: pieces('10.000'),
    reasonCode: 'short_delivery',
    disposition: 'accept' as const,
    note: null,
    photoFileIds: [],
  };
  const line = {
    purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
    toLocationId: receivingSampleIds.location,
    countedQuantity: pieces('110.000'),
    discrepancies: [excess],
    lineId: null,
    lot: null,
    units: [],
  };
  const saved = await clerkApi.saveGoodsReceiptDraft({
    lines: [line],
    expectedReceiptId: receivingSampleIds.expectedReceipt,
    supplierId: receivingSampleIds.supplier,
    commandId: '0199b2a0-7c31-7abc-8def-000000000864',
    goodsReceiptId: null,
    expectedVersion: null,
    deliveryNoteRef: null,
    vehicleRef: null,
    photoFileIds: [],
  });
  if (!saved.ok) throw new Error(`The clerk's draft was refused: ${saved.failure.message}`);
  return clerkApi.withActor(receivingSamplePeople.approver.id, true);
}

describe('confirm by the approver', () => {
  it('#864 TC1 confirms the clerk’s saved draft without saving it again', async () => {
    const approverApi = await clerkSavesBeyondTolerance();
    const save = vi.spyOn(approverApi, 'saveGoodsReceiptDraft');
    const confirm = vi.spyOn(approverApi, 'confirmGoodsReceipt');
    renderReceiving(approverApi, 'review');

    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));

    expect(await screen.findByText(/Confirmed as GRN-/)).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('#864 TC2 refuses the approver’s own edit with the same-person message on the review', async () => {
    const approverApi = await clerkSavesBeyondTolerance();
    const save = vi.spyOn(approverApi, 'saveGoodsReceiptDraft');
    renderReceiving(approverApi);
    fireEvent.change(await screen.findByLabelText(/^Lot, /), { target: { value: 'LOT-EDIT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));

    expect(
      await screen.findByText(purchasingCommandErrors.samePersonApproval.message, { exact: false }),
    ).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Confirm GRN' })).toBeInTheDocument();
  });
});
