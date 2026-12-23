import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { packageWeightErrors, type RecordPackageWeightInput } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  type PackageWeightWriteResult,
  type PurchasingWriteResult,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

const tooManyDecimals = {
  ok: false,
  failure: {
    code: 'too_many_decimals',
    message: 'The quantity has more decimals than its unit allows.',
  },
} as const satisfies PackageWeightWriteResult;

/** Keeps every weighing command it is given, and can refuse the first ones. */
class RecordingApi extends MemoryPurchasingApi {
  readonly commands: RecordPackageWeightInput[] = [];
  refusals = 0;
  networkFailures = 0;

  override recordPackageWeight(
    command: RecordPackageWeightInput,
  ): Promise<PackageWeightWriteResult> {
    this.commands.push(command);
    if (this.networkFailures > 0) {
      this.networkFailures -= 1;
      return Promise.reject(new Error('The network dropped.'));
    }
    if (this.refusals > 0) {
      this.refusals -= 1;
      return Promise.resolve(tooManyDecimals);
    }
    return super.recordPackageWeight(command);
  }
}

/** Refuses confirm the way the server does when a package beyond tolerance has no reason. */
class ReasonMissingApi extends MemoryPurchasingApi {
  override confirmGoodsReceipt(): Promise<PurchasingWriteResult> {
    return Promise.resolve({ ok: false, failure: { ...packageWeightErrors.reasonMissing } });
  }
}

const screenProps = (api: MemoryPurchasingApi) => ({
  api,
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  defaultLocationId: receivingSampleIds.location,
  locations: receivingSampleLocations,
  reasonOptions: receivingSampleReasons,
  canApprove: false,
  onConfirmed: vi.fn(),
});

function renderReceiving(api: MemoryPurchasingApi) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen {...screenProps(api)} />
    </UiKitProvider>,
  );
}

const counter = { currentUserId: receivingSamplePeople.counter.id };

/** Saves the draft from the screen, which counts each line at its open quantity. */
async function openDraftScreen(api: MemoryPurchasingApi) {
  renderReceiving(api);
  await userEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
  await screen.findByRole('table', { name: 'Packages' });
}

function scanBox() {
  return screen.getByRole('textbox', { name: 'Scan a package label' });
}

function weightBox(code: string) {
  return screen.getByRole('textbox', { name: `Gross weight of ${code}` });
}

function rowOf(code: string) {
  return screen.getByRole('row', { name: new RegExp(code) });
}

function firstCommand(api: RecordingApi): RecordPackageWeightInput {
  const [command] = api.commands;
  if (!command) throw new Error('No weighing command was sent.');
  return command;
}

describe('scanning and weighing packages on the receiving screen', () => {
  it('RCV-T16 TC1 highlights the scanned package, ignoring case, and focuses its weight box', async () => {
    await openDraftScreen(new MemoryPurchasingApi(counter));

    await userEvent.type(scanBox(), 'pkg-000002{Enter}');

    expect(rowOf('PKG-000002')).toHaveAttribute('aria-current', 'true');
    expect(weightBox('PKG-000002')).toHaveFocus();
    expect(screen.getByText('Package PKG-000002 · SUP-PKG-002')).toBeInTheDocument();
  });

  it('RCV-T16 TC2 says an unknown code is not on this delivery and changes nothing else', async () => {
    const api = new RecordingApi(counter);
    await openDraftScreen(api);
    await userEvent.type(scanBox(), 'PKG-000002{Enter}');

    await userEvent.type(scanBox(), 'PKG-999999{Enter}');

    expect(screen.getByText('PKG-999999 is not on this delivery')).toBeInTheDocument();
    expect(rowOf('PKG-000002')).toHaveAttribute('aria-current', 'true');
    expect(
      within(screen.getByRole('table', { name: 'Packages' })).getAllByRole('row'),
    ).toHaveLength(6);
    expect(api.commands).toHaveLength(0);
  });

  it('RCV-T16 TC3 sends one weighing in the declared unit and shows the new result', async () => {
    const api = new RecordingApi(counter);
    await openDraftScreen(api);

    await userEvent.type(weightBox('PKG-000004'), '30.1{Enter}');

    await waitFor(() => {
      expect(rowOf('PKG-000004')).toHaveTextContent('Within');
    });
    expect(api.commands).toHaveLength(1);
    expect(firstCommand(api)).toMatchObject({
      grossWeight: { value: '30.1', unit: 'KGM' },
      packageId: expect.any(String),
      reasonCode: null,
      businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    expect(rowOf('PKG-000004')).toHaveTextContent('30.1 kg');
  });

  it('RCV-T16 TC3 reuses the command id when the same weight is sent again after a refusal', async () => {
    const api = new RecordingApi(counter);
    await openDraftScreen(api);
    api.refusals = 1;

    await userEvent.type(weightBox('PKG-000004'), '30.123456{Enter}');
    expect(
      await screen.findByText('The quantity has more decimals than its unit allows.'),
    ).toBeInTheDocument();
    await userEvent.type(weightBox('PKG-000004'), '{Enter}');

    await waitFor(() => {
      expect(api.commands).toHaveLength(2);
    });
    const [refused, retried] = api.commands;
    expect(retried?.commandId).toBe(refused?.commandId);
    expect(rowOf('PKG-000004')).toHaveTextContent('30.123456 kg');
  });

  it('RCV-U7 TC12 reuses the command id when a weighing that failed on the network is sent again after the review and Back', async () => {
    const api = new RecordingApi(counter);
    await openDraftScreen(api);
    api.networkFailures = 1;
    await userEvent.type(weightBox('PKG-000004'), '30.1{Enter}');
    expect(
      await screen.findByText('The result is not known. Press again: sending it again is safe.'),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Back to receiving' }));
    await screen.findByRole('table', { name: 'Packages' });
    await userEvent.type(weightBox('PKG-000004'), '30.1{Enter}');

    await waitFor(() => {
      expect(api.commands).toHaveLength(2);
    });
    const [failed, retried] = api.commands;
    expect(retried?.commandId).toBe(failed?.commandId);
  });

  it('RCV-T16 TC4 sends the same weight again with the reason chosen and lowers the warning count', async () => {
    const api = new RecordingApi(counter);
    await openDraftScreen(api);
    await userEvent.type(weightBox('PKG-000004'), '29.0{Enter}');
    expect(await screen.findByText('2 packages need a reason')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('combobox', { name: 'Reason for PKG-000004' }));
    await userEvent.click(await screen.findByTitle('Moisture'));

    expect(await screen.findByText('1 package needs a reason')).toBeInTheDocument();
    expect(api.commands).toHaveLength(2);
    const [first, second] = api.commands;
    expect(second?.grossWeight).toEqual(first?.grossWeight);
    expect(second?.reasonCode).toBe('moisture');
    expect(second?.commandId).not.toBe(first?.commandId);
  });

  it('RCV-T16 TC5 names the packages that need a reason when confirm is refused', async () => {
    await openDraftScreen(new ReasonMissingApi(counter));

    await userEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Give a reason for each package beyond tolerance before confirming: PKG-000003.',
    );
  });

  it('RCV-T16 TC6 disables the scan box with no draft and after the receipt is confirmed', async () => {
    renderReceiving(new MemoryPurchasingApi(counter));
    await screen.findByText('Start unloading to weigh packages');
    expect(scanBox()).toBeDisabled();
    cleanup();

    await openDraftScreen(new MemoryPurchasingApi(counter));
    expect(scanBox()).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Back to receiving' }));
    await screen.findByRole('table', { name: 'Packages' });

    await waitFor(() => {
      expect(scanBox()).toBeDisabled();
    });
  });
});
