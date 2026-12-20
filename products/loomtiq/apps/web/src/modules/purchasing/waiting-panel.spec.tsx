import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

/** The panel is the Waiting section: its heading names the region the figures sit in. */
function statusTexts(): string {
  return screen
    .getAllByRole('status')
    .map((notice) => notice.textContent ?? '')
    .join(' ');
}

function waitingSection() {
  return within(screen.getByRole('region', { name: 'Waiting' }));
}

function stepNamed(name: string) {
  const steps = within(screen.getByRole('navigation', { name: 'Receiving progress' }));
  return steps.getByText(name).closest('li');
}

async function waitReady() {
  await screen.findByRole('heading', { name: /^ER-\S+ · / });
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
    expect(waitingSection().getByText('Gate in').querySelector('time')).toHaveAttribute(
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
    expect(screen.queryByRole('region', { name: 'Waiting' })).toBeNull();
  });

  it('RCV-U1 TC7 reads the waiting status once per load for the steps and the panel', async () => {
    const api = apiWith(() => undefined);
    const read = vi.spyOn(api, 'waitingStatus');
    renderReceiving(api);
    await waitReady();
    await screen.findByText('Charge so far');

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('RCV-U1 TC4 marks Gate in waiting when the delivery has no visit', async () => {
    const api = apiWith((sample) => {
      sample.waitingStatus = null;
    });
    const read = vi.spyOn(api, 'waitingStatus');
    renderReceiving(api);
    await waitReady();
    await waitFor(() => expect(read).toHaveBeenCalled());
    await act(async () => {
      await read.mock.results[0]?.value;
    });

    expect(stepNamed('Gate in')).toHaveTextContent('Waiting');
  });

  it('RCV-U1 TC4 marks Gate in done when the delivery has a visit', async () => {
    renderReceiving(apiWith(() => undefined));
    await waitReady();
    await screen.findByText('Charge so far');

    expect(stepNamed('Gate in')).toHaveTextContent('Done');
  });

  it('RCV-U1 TC3 Gate in stays Done after confirm when no waiting charge is recorded', async () => {
    const api = apiWith((sample) => {
      if (sample.waitingStatus) {
        sample.waitingStatus = { ...sample.waitingStatus, terms: null, amount: null };
      }
    });
    const readReceipt = api.goodsReceipt.bind(api);
    vi.spyOn(api, 'goodsReceipt').mockImplementation(async (id) => {
      const receipt = await readReceipt(id);
      return receipt && { ...receipt, waitingCharge: null };
    });
    renderReceiving(api);
    await waitReady();
    await screen.findByText('No waiting terms for this supplier');
    expect(stepNamed('Gate in')).toHaveTextContent('Done');

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
    await waitFor(() => {
      expect(statusTexts()).toMatch(/Confirmed as GRN-/);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back to receiving' }));

    await waitFor(() =>
      expect(screen.queryByText('No waiting terms for this supplier')).toBeNull(),
    );
    expect(stepNamed('Gate in')).toHaveTextContent('Done');
  });

  it('#122 TC4 shows the recorded charge after confirm', async () => {
    renderReceiving(apiWith(() => undefined));
    await waitReady();
    await screen.findByText('Charge so far');

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back to receiving' }));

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
    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));

    await waitFor(() => {
      expect(statusTexts()).toMatch(/Confirmed as GRN-/);
    });
  });
});
