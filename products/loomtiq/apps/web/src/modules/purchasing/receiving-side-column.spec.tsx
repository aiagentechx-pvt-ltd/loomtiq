import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

afterEach(cleanup);

function renderReceiving(options: { onPrintLabels?: () => void } = {}) {
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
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
        onPrintLabels={options.onPrintLabels}
      />
    </UiKitProvider>,
  );
}

async function press(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}

async function startThenPause(reason: string) {
  await press('Start unloading');
  await screen.findByRole('timer');
  await press('Pause');
  const dialog = await screen.findByRole('dialog');
  const reasonField = within(dialog).getByLabelText(/Reason for the pause/);
  fireEvent.change(reasonField, { target: { value: reason } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));
  await screen.findByRole('button', { name: 'Resume' });
}

async function activityRegion() {
  return screen.findByRole('region', { name: 'Activity' });
}

describe('receiving side column', () => {
  it('RCV-U3 TC1 puts the work in the main column and the side cards in the aside', async () => {
    const { container } = renderReceiving();
    await screen.findByRole('region', { name: 'Lines' });

    const mainColumn = container.querySelector<HTMLElement>('.lq-main-aside > .lq-main-aside-main');
    const sideColumn = container.querySelector<HTMLElement>('.lq-main-aside > .lq-main-aside-side');
    expect(mainColumn).not.toBeNull();
    expect(sideColumn).not.toBeNull();
    const main = within(mainColumn ?? container);
    const aside = within(sideColumn ?? container);
    expect(main.getByRole('region', { name: 'Lines' })).toBeInTheDocument();
    expect(aside.getByRole('region', { name: 'Open pallets' })).toBeInTheDocument();
    expect(aside.getByRole('region', { name: 'Activity' })).toBeInTheDocument();
  });

  it('RCV-U3 TC1 draws the two columns outside any entity card so the aside has its width', async () => {
    const { container } = renderReceiving();
    await screen.findByRole('region', { name: 'Lines' });

    const columns = container.querySelector('.lq-main-aside');
    expect(columns).not.toBeNull();
    expect(columns?.closest('.lq-entity-card')).toBeNull();
    expect(columns?.closest('.lq-entity-page')).toBeNull();
  });

  it('RCV-U3 TC3 keeps the unloading, lines, packages and photos cards and drops the receipt card', async () => {
    renderReceiving();
    await press('Save draft');
    await screen.findByRole('table', { name: 'Packages' });

    for (const name of ['Unloading', 'Lines', 'Packages', 'Photos']) {
      expect(screen.getByRole('region', { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole('region', { name: 'Receipt' })).toBeNull();
    expect(screen.queryByText('Expected date')).toBeNull();
  });

  it('RCV-U3 TC4 lists the newest event first with its reason and who recorded it', async () => {
    renderReceiving();
    await startThenPause('Forklift unavailable');

    const rows = within(await activityRegion()).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Paused: Forklift unavailable');
    expect(rows[0]).toHaveTextContent(receivingSamplePeople.counter.name);
    expect(rows[1]).toHaveTextContent('Unloading started');
  });

  it('RCV-U3 TC5 shows two rows after a start and a pause', async () => {
    renderReceiving();
    await startThenPause('Forklift unavailable');

    const rows = within(await activityRegion()).getAllByRole('listitem');
    // The weighings the sample already has are merged in; only the timer rows are counted here.
    const timerRows = rows.filter((row) => !/ weighed: /.test(row.textContent ?? ''));
    expect(timerRows).toHaveLength(2);
  });

  it('RCV-U3 TC6 says nothing yet before the timer has started', async () => {
    renderReceiving();

    const region = await activityRegion();
    expect(within(region).getByText('Nothing yet')).toBeInTheDocument();
    expect(within(region).queryByRole('listitem')).toBeNull();
  });

  it('RCV-U3 TC7 ties each turned-off action to its reason', async () => {
    renderReceiving();
    await activityRegion();

    for (const name of [
      'Close pallet & print label',
      'Print package labels',
      'View sampling plan',
    ]) {
      const button = screen.getByRole('button', { name });
      const reasonId = button.getAttribute('aria-describedby');
      expect(button).toBeDisabled();
      expect(reasonId).not.toBeNull();
      expect(document.getElementById(reasonId ?? '')).toHaveTextContent(/\S/);
    }
  });

  it('RCV-U3 TC8 prints the package labels when the screen is given a handler', async () => {
    const onPrintLabels = vi.fn();
    renderReceiving({ onPrintLabels });

    await press('Print package labels');

    expect(onPrintLabels).toHaveBeenCalledTimes(1);
  });

  it('RCV-U3 TC9 has no axe violations with the side column showing activity', async () => {
    const { container } = renderReceiving({ onPrintLabels: vi.fn() });
    await press('Start unloading');
    await screen.findByText('Unloading started');

    const result = await axe.run(container, { resultTypes: ['violations'] });

    expect(result.violations).toEqual([]);
  });
});
