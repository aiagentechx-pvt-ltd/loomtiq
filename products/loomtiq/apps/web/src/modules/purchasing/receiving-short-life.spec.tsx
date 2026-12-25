import axe from 'axe-core';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shelfLifeErrors, type ConfirmGoodsReceiptInput } from '@loomtiq/contracts';
import {
  createPurchasingReceivingSample,
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  type PurchasingWriteResult,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const { code, message } = shelfLifeErrors.receiptLifeTooShort;

/** One delivery of two lines of one item: lines 3 and 5 of the purchase order. */
function twoLineSample() {
  const sample = createPurchasingReceivingSample();
  const secondLineId = '0199b2a0-7c31-7abc-8def-000000001555';
  const [orderLine] = sample.purchaseOrder.lines;
  const [expectedLine] = sample.expectedReceipt.lines;
  if (!orderLine || !expectedLine) throw new Error('The sample has no line.');
  sample.purchaseOrder.lines = [
    { ...orderLine, lineNumber: 3 },
    { ...orderLine, lineId: secondLineId, lineNumber: 5 },
  ];
  sample.expectedReceipt.lines = [
    expectedLine,
    { ...expectedLine, purchaseOrderLineId: secondLineId },
  ];
  return sample;
}

/** Refuses the first line that is not accepted for short life, one at a time, the way the server does. */
class ShortLifeApi extends MemoryPurchasingApi {
  readonly confirms: ConfirmGoodsReceiptInput[] = [];

  constructor(
    private readonly refusedPart: 'shortLifeConfirmed' | 'lot.expiryDate',
    sample = createPurchasingReceivingSample(),
  ) {
    super({ currentUserId: receivingSamplePeople.counter.id, sample });
  }

  override async confirmGoodsReceipt(
    command: ConfirmGoodsReceiptInput,
  ): Promise<PurchasingWriteResult> {
    this.confirms.push(command);
    const draft = await this.goodsReceipt(command.goodsReceiptId);
    const accepted = command.shortLifeConfirmedLineIds ?? [];
    const refused = (draft?.lines ?? []).findIndex(({ lineId }) => !accepted.includes(lineId));
    if (refused === -1) return super.confirmGoodsReceipt(command);
    const field = `lines.${refused}.${this.refusedPart}`;
    const detail = `${message} (L-9, 2026-12-30, 5 days left)`;
    return { ok: false, failure: { code, message, fields: [{ field, message: detail }] } };
  }
}

/** Opens the review of the counted delivery and confirms it once. */
async function confirmOnce(api: MemoryPurchasingApi) {
  const { container } = render(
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
  await userEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
  return container;
}

const shortLifeButton = { name: 'Confirm short life' };

describe('a delivery with little life left', () => {
  it('#1555 TC3 names the line, its lot and date, and offers the confirmation', async () => {
    await confirmOnce(new ShortLifeApi('shortLifeConfirmed'));

    expect(await screen.findByRole('button', shortLifeButton)).toBeEnabled();
    const line = screen.getByText(/^Lot L-9 has too little life left/).closest('li');
    expect(line).toHaveTextContent(
      'line 1, ITEM-001 Lot L-9 has too little life left. Its expiry date is 30 Dec 2026. Confirm to receive it anyway.',
    );
    expect(screen.getByText(/^You accept every lot on the line/)).toBeDefined();
    expect(screen.queryByText(message)).toBeNull();
  });

  it('#1555 TC4 pressing the confirmation twice posts once, with the line and a new command id', async () => {
    const api = new ShortLifeApi('shortLifeConfirmed');
    await confirmOnce(api);

    await userEvent.dblClick(await screen.findByRole('button', shortLifeButton));

    expect(await screen.findByText(/^Confirmed as GRN-/)).toBeInTheDocument();
    expect(api.confirms).toHaveLength(2);
    const [refused, accepted] = api.confirms;
    expect(refused?.shortLifeConfirmedLineIds).toBeUndefined();
    expect(accepted?.shortLifeConfirmedLineIds).toHaveLength(1);
    expect(accepted?.commandId).not.toBe(refused?.commandId);
    expect(screen.queryByRole('button', shortLifeButton)).toBeNull();
  });

  it('#1555 TC4 accepts one short line after the other, named by purchase order line', async () => {
    const api = new ShortLifeApi('shortLifeConfirmed', twoLineSample());
    await confirmOnce(api);

    await screen.findByText('line 3, ITEM-001');
    await userEvent.click(screen.getByRole('button', shortLifeButton));
    await screen.findByText('line 5, ITEM-001');
    await userEvent.click(screen.getByRole('button', shortLifeButton));

    await screen.findByText(/^Confirmed as GRN-/);
    const acceptedCounts = api.confirms.map(
      ({ shortLifeConfirmedLineIds }) => shortLifeConfirmedLineIds?.length ?? 0,
    );
    expect(acceptedCounts).toEqual([0, 1, 2]);
    expect(new Set(api.confirms.map(({ commandId }) => commandId)).size).toBe(3);
  });

  it('#1555 TC4 asks again after a line is changed', async () => {
    const api = new ShortLifeApi('shortLifeConfirmed');
    await confirmOnce(api);
    await screen.findByRole('button', shortLifeButton);

    await userEvent.click(screen.getByRole('button', { name: 'Back to receiving' }));
    await userEvent.type(await screen.findByLabelText(/^Lot, /), 'X');
    await userEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    const confirmButton = await screen.findByRole('button', { name: 'Confirm GRN' });
    expect(screen.queryByRole('button', shortLifeButton)).toBeNull();
    await userEvent.click(confirmButton);

    expect(await screen.findByRole('button', shortLifeButton)).toBeEnabled();
    expect(api.confirms[1]?.shortLifeConfirmedLineIds).toBeUndefined();
  });

  it('#1555 TC5 offers no confirmation where the tenant refuses short life', async () => {
    await confirmOnce(new ShortLifeApi('lot.expiryDate'));

    const refusal = await screen.findByRole('alert');
    expect(await within(refusal).findByText(/It cannot be received\.$/)).toBeInTheDocument();
    expect(screen.queryByRole('button', shortLifeButton)).toBeNull();
    expect(screen.queryByText(/^You accept every lot on the line/)).toBeNull();
  });

  it('#1555 TC6 moves focus to the first line and says in words what is wrong', async () => {
    const container = await confirmOnce(new ShortLifeApi('shortLifeConfirmed'));

    expect(await screen.findByText('Short life left: confirm it to receive')).toBeInTheDocument();
    const firstLine = screen.getByText(/^Lot L-9 /).closest('li');
    await waitFor(() => expect(firstLine).toHaveFocus());
    await userEvent.tab();
    expect(screen.getByRole('button', shortLifeButton)).toHaveFocus();
    const { violations } = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(violations).toEqual([]);
  });
});
