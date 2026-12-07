import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMoney } from '@loomtiq/money';
import {
  createPurchasingReceivingSample,
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  type PurchasingReceivingApi,
  type ReceivingScreenProps,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

/** Intl separates the currency from the digits with a no-break space; the DOM text has a plain one. */
function bdtText(amount: string): string {
  return formatMoney({ amount, currency: 'BDT' }, 'en').replace(/ /g, ' ');
}

function screenProps(api: PurchasingReceivingApi): ReceivingScreenProps {
  return {
    api,
    expectedReceiptId: receivingSampleIds.expectedReceipt,
    defaultLocationId: receivingSampleIds.location,
    locations: receivingSampleLocations,
    reasonOptions: receivingSampleReasons,
    canApprove: false,
    onConfirmed: vi.fn(),
  };
}

function renderReceiving(api: PurchasingReceivingApi) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen {...screenProps(api)} />
    </UiKitProvider>,
  );
}

function apiWith(change: (sample: ReturnType<typeof createPurchasingReceivingSample>) => void) {
  const sample = createPurchasingReceivingSample();
  change(sample);
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
}

async function waitReady() {
  await screen.findByRole('heading', { name: /Goods receipt · ER-/ });
}

describe('waiting panel on the receiving screen', () => {
  it('#122 TC1 shows the waited time, the free time and the amount so far', async () => {
    renderReceiving(apiWith(() => undefined));
    await waitReady();

    const panel = await screen.findByRole('group', { name: 'Waited (hours:minutes)' });
    expect(panel).toHaveTextContent('01:00');
    expect(screen.getByRole('group', { name: 'Free time' })).toHaveTextContent('5 min');
    expect(screen.getByRole('group', { name: 'Charge so far' })).toHaveTextContent(
      bdtText('550.00'),
    );
    expect(screen.getByText('Gate in').querySelector('time')).toHaveAttribute(
      'dateTime',
      '2026-12-01T07:00:00.000Z',
    );
  });

  it('#122 TC2 shows the no-terms line and no amount for a supplier without terms', async () => {
    renderReceiving(
      apiWith((sample) => {
        if (sample.waitingStatus) {
          sample.waitingStatus = { ...sample.waitingStatus, terms: null, amount: null };
        }
      }),
    );
    await waitReady();

    expect(await screen.findByText('No waiting terms for this supplier')).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Charge so far' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Free time' })).toBeNull();
  });

  it('#122 TC3 shows no panel when the delivery has no gate visit', async () => {
    const api = apiWith((sample) => {
      sample.waitingStatus = null;
    });
    const read = vi.spyOn(api, 'waitingStatus');
    renderReceiving(api);
    await waitReady();

    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(screen.queryByRole('group', { name: 'Waited (hours:minutes)' })).toBeNull();
    expect(screen.queryByText('Gate in')).toBeNull();
  });

  it('#122 TC4 shows the recorded charge after confirm', async () => {
    renderReceiving(apiWith(() => undefined));
    await waitReady();
    await screen.findByText('Charge so far');

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    const recorded = await screen.findByRole('group', { name: 'Recorded waiting charge' });
    expect(recorded).toHaveTextContent(bdtText('550.00'));
    expect(screen.getByRole('group', { name: 'Chargeable time' })).toHaveTextContent('55 min');
    expect(screen.getByRole('group', { name: 'Free time' })).toHaveTextContent('5 min');
    expect(screen.queryByRole('group', { name: 'Charge so far' })).toBeNull();
  });

  it('#122 TC5 shows the error when the status read fails and still saves and confirms', async () => {
    const api = apiWith(() => undefined);
    vi.spyOn(api, 'waitingStatus').mockRejectedValue(new Error('down'));
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await waitReady();

    expect(await screen.findByText(/The waiting figures could not be loaded/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Confirmed as GRN-/);
    });
  });
});
