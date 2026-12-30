import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupplierClaim, SupplierClaimListQuery } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const COUNTED = 'Counted, line 1, ITEM-001';
const EARLIER_CLAIMS = 'Earlier claims of line 1, ITEM-001';
const pieces = (value: string) => ({ value, unit: 'PCS' });

/** 40 pieces of the first order line, claimed as short on an earlier goods receipt. */
async function shortageClaim(api: MemoryPurchasingApi): Promise<SupplierClaim> {
  const expected = await api.expectedReceipt(receivingSampleIds.expectedReceipt);
  const line = expected?.lines[0];
  if (!expected || !line) throw new Error('The sample delivery has no line.');
  return {
    id: '0199b2a0-7c31-7abc-8def-000000000901',
    version: 1,
    status: 'open',
    supplier: expected.supplier,
    purchaseOrder: { id: line.purchaseOrder.id, number: 'PO-26-0042' },
    purchaseOrderLineId: line.purchaseOrderLineId,
    purchaseOrderLineNumber: 1,
    item: line.item,
    goodsReceipt: { id: '0199b2a0-7c31-7abc-8def-000000000902', number: 'GRN-26-0007' },
    closedExpectedReceiptId: null,
    kind: 'short',
    quantity: pieces('40'),
    openQuantity: pieces('40'),
    reasonCode: 'short_delivery',
    note: null,
    claimedOn: '2026-12-28',
  };
}

function newApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

function claimsOf(rows: SupplierClaim[]) {
  return {
    claims: vi.fn((_query: SupplierClaimListQuery) =>
      Promise.resolve({ rows, nextPageToken: null }),
    ),
  };
}

function receivingPage(args: {
  api: MemoryPurchasingApi;
  claims: SupplierClaim[];
  view?: 'work' | 'review';
}) {
  return (
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen
        api={args.api}
        claimsApi={claimsOf(args.claims)}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={false}
        onConfirmed={vi.fn()}
        view={args.view}
      />
    </UiKitProvider>
  );
}

async function openWithClaim() {
  const api = newApi();
  const claim = await shortageClaim(api);
  const page = render(receivingPage({ api, claims: [claim] }));
  const section = await screen.findByRole('region', { name: EARLIER_CLAIMS });
  return { api, claim, page, section };
}

function count(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: COUNTED }), { target: { value } });
}

const claimField = () => screen.getByLabelText(/GRN-26-0007, .*40 PCS open/);

function replace(value: string) {
  fireEvent.change(claimField(), { target: { value } });
}

async function saveDraft(api: MemoryPurchasingApi) {
  const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(save).toHaveResolved());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
  return save.mock.calls[0]?.[0];
}

/** Records a shortage of `quantity`, claimed from the supplier: what the form starts with. */
async function addShortClaim(quantity: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add discrepancy' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add discrepancy' });
  fireEvent.change(within(dialog).getByLabelText(/^Quantity/), { target: { value: quantity } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
  return dialog;
}

describe('goods that replace earlier claims, on the receiving page', () => {
  it('#2417 TC1 saves the claim with its quantity and shows both when the draft is opened again', async () => {
    const { api, claim, page } = await openWithClaim();
    count('100');
    replace('15');
    const saved = await saveDraft(api);
    expect(saved?.lines[0]?.replacesClaims).toEqual([
      { claimId: claim.id, quantity: pieces('15') },
    ]);
    page.unmount();

    render(receivingPage({ api, claims: [claim] }));
    await screen.findByRole('region', { name: EARLIER_CLAIMS });
    expect(claimField()).toHaveValue('15');
  });

  it('#2417 TC1 takes the claim off the line when its field is emptied', async () => {
    const { api } = await openWithClaim();
    count('100');
    replace('15');
    replace('');
    expect((await saveDraft(api))?.lines[0]?.replacesClaims).toEqual([]);
  });

  it('#2417 TC2 sends nothing while the quantity of a claim is no number', async () => {
    const { api } = await openWithClaim();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    count('100');
    replace('1x');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(save).not.toHaveBeenCalled();
  });

  it('#2417 TC4 says on the review that settling a claim needs the approval right', async () => {
    const { api, claim, page } = await openWithClaim();
    count('100');
    replace('15');
    await saveDraft(api);
    page.unmount();

    render(receivingPage({ api, claims: [claim], view: 'review' }));
    expect(
      await screen.findByText(/Confirming settles it and needs the approval right/),
    ).toBeVisible();
    expect(screen.getByText(/a person with the approval right must confirm/)).toBeVisible();
  });

  it('#2417 TC6 shows nothing about claims when the order line has none, or only for too many goods', async () => {
    const api = newApi();
    const claim = await shortageClaim(api);
    const ofAnotherLine = { ...claim, purchaseOrderLineId: '0199b2a0-7c31-7abc-8def-000000000903' };
    const ofExcess = { ...claim, kind: 'excess' as const };
    render(receivingPage({ api, claims: [ofAnotherLine, ofExcess] }));
    await screen.findByRole('textbox', { name: COUNTED });
    expect(screen.queryByRole('region', { name: EARLIER_CLAIMS })).toBeNull();
  });

  it('#2417 TC6 reads the open claims of the supplier only', async () => {
    const api = newApi();
    const claim = await shortageClaim(api);
    const claimsApi = claimsOf([claim]);
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <ReceivingScreen
          api={api}
          claimsApi={claimsApi}
          expectedReceiptId={receivingSampleIds.expectedReceipt}
          defaultLocationId={receivingSampleIds.location}
          locations={receivingSampleLocations}
          reasonOptions={receivingSampleReasons}
          canApprove
          onConfirmed={vi.fn()}
        />
      </UiKitProvider>,
    );
    await screen.findByRole('region', { name: EARLIER_CLAIMS });
    expect(claimsApi.claims).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        statuses: ['open', 'partly_settled'],
        supplierId: claim.supplier.id,
      }),
    );
  });

  it('#2417 TC7 offers to claim only what is missing less the open claims', async () => {
    const { section } = await openWithClaim();
    count('50');
    expect(section).toHaveTextContent('At most 10 PCS can still be claimed as short.');
    replace('15');
    expect(section).toHaveTextContent('At most 25 PCS can still be claimed as short.');
  });

  it('#2417 TC7 refuses to add a claim for more than that, and says how much is left', async () => {
    await openWithClaim();
    count('50');
    const dialog = await addShortClaim('11');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('At most 10 PCS');

    fireEvent.change(within(dialog).getByLabelText(/^Quantity/), { target: { value: '10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/Short · 10 PCS · Claim/)).toBeInTheDocument();
  });

  it('#2417 has no axe violations with an earlier claim showing', async () => {
    const { page } = await openWithClaim();
    const { violations } = await axe.run(page.container);
    expect(violations).toEqual([]);
  });
});
