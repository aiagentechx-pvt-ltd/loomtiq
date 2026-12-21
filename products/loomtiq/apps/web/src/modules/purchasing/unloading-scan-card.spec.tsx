import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
});

const screenProps = {
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  defaultLocationId: receivingSampleIds.location,
  locations: receivingSampleLocations,
  reasonOptions: receivingSampleReasons,
  canApprove: false,
};

function renderReceiving() {
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen {...screenProps} api={api} onConfirmed={vi.fn()} />
    </UiKitProvider>,
  );
}

async function openDraft() {
  renderReceiving();
  await userEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
  await screen.findByRole('table', { name: 'Packages' });
}

const scanBox = () => screen.getByRole('textbox', { name: 'Scan a package label' });
const weightBox = (code: string) =>
  screen.getByRole('textbox', { name: `Gross weight of ${code}` });

function stripOf(detail: string) {
  return screen.getByText(detail).closest('.lq-scan-result');
}

describe('unloading and scan card', () => {
  it('RCV-U5 TC1 keeps the scan box off until a draft exists', async () => {
    renderReceiving();

    await screen.findByText('Start unloading to weigh packages');
    expect(scanBox()).toBeDisabled();
  });

  it('RCV-U5 names the vehicle with the weighed and total counts, beside a turned-off Second vehicle', async () => {
    await openDraft();

    expect(await screen.findByRole('tab', { name: 'VEH-0001 · 3 / 5' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Second vehicle' })).toBeDisabled();
    expect(screen.getByText('Packages weighed 3 of 5')).toBeInTheDocument();
  });

  it('RCV-U5 TC2 shows a found strip with no Undo for a scanned package', async () => {
    await openDraft();

    await userEvent.type(scanBox(), 'pkg-000002{Enter}');

    expect(stripOf('Package PKG-000002 · SUP-PKG-002')).toHaveAttribute('data-tone', 'ok');
    expect(screen.getByText('Found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('RCV-U5 TC3 shows an unknown strip for a code that is not on the delivery', async () => {
    await openDraft();

    await userEvent.type(scanBox(), 'PKG-999999{Enter}');

    expect(stripOf('PKG-999999 is not on this delivery')).toHaveAttribute('data-tone', 'warning');
    expect(screen.getByText('Unknown')).toBeInTheDocument();
  });

  it('RCV-U5 TC4 shows a within weighing as ok and an under weighing as a warning', async () => {
    await openDraft();

    await userEvent.type(weightBox('PKG-000004'), '30.1{Enter}');
    await waitFor(() => {
      expect(stripOf('Package PKG-000004 weighed')).toHaveAttribute('data-tone', 'ok');
    });
    expect(screen.getByText('Within', { selector: '.lq-scan-result-word' })).toBeInTheDocument();

    await userEvent.type(weightBox('PKG-000001'), '20{Enter}');
    await waitFor(() => {
      expect(stripOf('Package PKG-000001 weighed')).toHaveAttribute('data-tone', 'warning');
    });
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('RCV-U5 TC9 has no axe violations with the timer running and a strip shown', async () => {
    const { container } = renderReceiving();
    await userEvent.click(await screen.findByRole('button', { name: 'Start unloading' }));
    await screen.findByRole('timer');
    await userEvent.type(scanBox(), 'PKG-000002{Enter}');

    const result = await axe.run(container, { resultTypes: ['violations'] });

    expect(result.violations).toEqual([]);
  });
});
