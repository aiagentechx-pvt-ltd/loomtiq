import axe from 'axe-core';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shelfLifeErrors, type ConfirmGoodsReceiptInput } from '@loomtiq/contracts';
import {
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

/** Refuses the only line for short life, the way the server does, until the confirm accepts it. */
class ShortLifeApi extends MemoryPurchasingApi {
  readonly confirms: ConfirmGoodsReceiptInput[] = [];

  constructor(private readonly refusedPart: 'shortLifeConfirmed' | 'lot.expiryDate') {
    super({ currentUserId: receivingSamplePeople.counter.id });
  }

  override async confirmGoodsReceipt(
    command: ConfirmGoodsReceiptInput,
  ): Promise<PurchasingWriteResult> {
    this.confirms.push(command);
    if (command.shortLifeConfirmedLineIds !== undefined) return super.confirmGoodsReceipt(command);
    const field = `lines.0.${this.refusedPart}`;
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
      'ITEM-001 Lot L-9 has too little life left. Its expiry date is 30 Dec 2026. Confirm to receive it anyway.',
    );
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

  it('#1555 TC4 asks again after a line is changed, because another lot was accepted', async () => {
    const api = new ShortLifeApi('shortLifeConfirmed');
    await confirmOnce(api);
    await screen.findByRole('button', shortLifeButton);

    await userEvent.click(screen.getByRole('button', { name: 'Back to receiving' }));
    await userEvent.type(await screen.findByLabelText(/^Lot, /), 'X');
    await userEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));

    await screen.findByRole('button', { name: 'Confirm GRN' });
    expect(screen.queryByRole('button', shortLifeButton)).toBeNull();
  });

  it('#1555 TC5 offers no confirmation where the tenant refuses short life', async () => {
    await confirmOnce(new ShortLifeApi('lot.expiryDate'));

    const refusal = await screen.findByRole('alert');
    expect(await within(refusal).findByText(/It cannot be received\.$/)).toBeInTheDocument();
    expect(screen.queryByRole('button', shortLifeButton)).toBeNull();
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
