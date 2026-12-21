import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderReceiving(api: MemoryPurchasingApi) {
  return render(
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

function newApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

async function press(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}

async function startUnloading() {
  await press('Start unloading');
  await screen.findByRole('timer');
}

async function pauseFor(reason: string) {
  await press('Pause');
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText(/Reason for the pause/), {
    target: { value: reason },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));
  await screen.findByRole('button', { name: 'Resume' });
}

describe('unloading timer', () => {
  it('#67 TC1 saves the draft before it sends the start', async () => {
    const api = newApi();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    const record = vi.spyOn(api, 'recordUnloading');
    renderReceiving(api);

    await startUnloading();

    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: 'start', reason: null }));
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(record.mock.invocationCallOrder[0] ?? 0);
  });

  it('#67 TC2 shows hh:mm:ss, ticks each second and is not announced', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderReceiving(newApi());

    await startUnloading();
    const timer = screen.getByRole('timer', { name: 'Time worked' });
    expect(timer).toHaveTextContent(/^00:00:0\d$/);
    expect(timer).not.toHaveAttribute('aria-live', 'polite');
    act(() => {
      vi.advanceTimersByTime(65_000);
    });

    expect(timer).toHaveTextContent(/^00:01:0[56]$/);
  });

  it('#67 TC3 asks for a pause reason and stops the timer', async () => {
    const api = newApi();
    const record = vi.spyOn(api, 'recordUnloading');
    renderReceiving(api);
    await startUnloading();
    const goodsReceiptId = record.mock.calls[0]?.[0].goodsReceiptId ?? '';

    await press('Pause');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Pause' })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Reason for the pause/), {
      target: { value: 'Forklift unavailable' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));

    await screen.findByRole('button', { name: 'Resume' });
    const saved = await api.goodsReceipt(goodsReceiptId);
    expect(saved?.unloading.state).toBe('paused');
    expect(saved?.unloading.runningSince).toBeNull();
    expect(saved?.unloading.events.at(-1)?.reason).toBe('Forklift unavailable');
  });

  it('#67 TC4 offers Resume on a paused timer and runs again after it', async () => {
    renderReceiving(newApi());
    await startUnloading();
    await pauseFor('Break');

    await press('Resume');

    expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
  });

  it('#67 TC5 removes the controls on complete and keeps the worked time', async () => {
    renderReceiving(newApi());
    await startUnloading();

    await press('Unloading complete');

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Unloading complete' })).toBeNull();
    });
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    expect(screen.getByRole('timer')).toHaveTextContent(/^\d\d:\d\d:\d\d$/);
  });

  it('#67 TC6 hides the controls once the receipt is confirmed and shows a refusal', async () => {
    const api = newApi();
    const refusal = 'This unloading action does not fit the current unloading state.';
    renderReceiving(api);
    await screen.findByRole('button', { name: 'Start unloading' });
    vi.spyOn(api, 'recordUnloading').mockResolvedValueOnce({
      ok: false,
      failure: { code: 'unloading_not_allowed', message: refusal },
    });

    await press('Start unloading');
    expect(await screen.findByRole('alert')).toHaveTextContent(refusal);
    // The spinner of the refused press can stay in the name while jsdom ends no animation.
    const retry = await screen.findByRole('button', { name: /Start unloading/ });
    await waitFor(() => expect(retry).not.toHaveAttribute('aria-busy'));
    fireEvent.click(retry);
    await screen.findByRole('timer');
    await press('Review & confirm GRN');
    await press('Confirm GRN');
    await screen.findByText(/Confirmed as GRN-/);
    await press('Back to receiving');

    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Unloading complete' })).toBeNull();
    expect(screen.getByRole('timer')).toBeInTheDocument();
  });

  it('#67 TC7 has no axe violations while the timer runs', async () => {
    const { container } = renderReceiving(newApi());
    await startUnloading();

    const result = await axe.run(container, { resultTypes: ['violations'] });

    expect(result.violations).toEqual([]);
  });
});
