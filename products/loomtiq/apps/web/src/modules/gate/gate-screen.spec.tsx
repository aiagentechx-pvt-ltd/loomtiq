import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gateCommandErrors } from '@loomtiq/contracts';
import { formatMoney } from '@loomtiq/money';
import {
  createGateSample,
  GateScreen,
  MemoryGateApi,
  WAITING_REFRESH_MS,
  type ExpectedReceiptChoice,
  type GateScreenProps,
  type LoadWaiting,
} from '@loomtiq/gate/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Intl separates the currency from the digits with a no-break space; the DOM text has a plain one. */
function bdtText(amount: string): string {
  return formatMoney({ amount, currency: 'BDT' }, 'en').replace(/ /g, ' ');
}

function renderGate(props: Partial<GateScreenProps> = {}) {
  const sample = createGateSample();
  const api = props.api ?? new MemoryGateApi({ choices: [sample.choice] });
  const loadWaiting: LoadWaiting =
    props.loadWaiting ??
    (async () => {
      return [];
    });
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <GateScreen
        api={api}
        expectedReceiptChoices={props.expectedReceiptChoices ?? [sample.choice]}
        loadWaiting={loadWaiting}
        canRecordGateIn={props.canRecordGateIn ?? true}
        canRecordGateOut={props.canRecordGateOut ?? true}
      />
    </UiKitProvider>,
  );
  return { ...view, api, sample, loadWaiting };
}

async function waitReady() {
  expect(await screen.findByRole('heading', { name: 'Gate entry' })).toBeInTheDocument();
  await screen.findByRole('heading', { name: 'Vehicles on site' });
}

async function pickReceipt(choice: ExpectedReceiptChoice) {
  const label = `${choice.expectedReceiptNumber} · ${choice.supplier.code} ${choice.supplier.name}`;
  fireEvent.click(screen.getByRole('checkbox', { name: label }));
}

describe('gate screen', () => {
  it('#123 TC1 gates in with a UUIDv7 commandId, clears the form, and lists the vehicle', async () => {
    const { sample } = renderGate();
    await waitReady();

    await pickReceipt(sample.choice);
    fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
      target: { value: 'TRK-9001' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /^Driver name/ }), {
      target: { value: 'Asha' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));

    await waitFor(() => {
      expect(screen.getByText('TRK-9001')).toBeInTheDocument();
    });
    expect(screen.getByRole('textbox', { name: /^Vehicle/ })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: /^Driver name/ })).toHaveValue('');
    const row = screen.getByText('TRK-9001').closest('tr');
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByRole('time')).toHaveAttribute('dateTime');
  });

  it('#123 TC2 shows the contract field error for an empty vehicle and sends nothing', async () => {
    const api = new MemoryGateApi({ choices: [createGateSample().choice] });
    const recordGateIn = vi.spyOn(api, 'recordGateIn');
    const sample = createGateSample();
    renderGate({ api, expectedReceiptChoices: [sample.choice] });
    await waitReady();

    await pickReceipt(sample.choice);
    fireEvent.change(screen.getByRole('textbox', { name: /^Driver name/ }), {
      target: { value: 'Asha' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));

    await waitFor(() => {
      expect(screen.getByText(/expected string to have|Too small|at least 1/i)).toBeInTheDocument();
    });
    expect(recordGateIn).not.toHaveBeenCalled();
  });

  it('#123 TC3 keeps inputs on refusal and reuses the same commandId on retry', async () => {
    const sample = createGateSample();
    const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] });
    const calls: { commandId: string }[] = [];
    const original = api.recordGateIn.bind(api);
    api.recordGateIn = async (command) => {
      calls.push({ commandId: command.commandId });
      return original(command);
    };
    renderGate({ api, expectedReceiptChoices: [sample.choice] });
    await waitReady();

    await pickReceipt(sample.choice);
    fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
      target: { value: 'TRK-9002' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /^Driver name/ }), {
      target: { value: 'Asha' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Gate in/ }));

    expect(
      await screen.findByText(gateCommandErrors.expectedReceiptOnSite.message),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Vehicle/ })).toHaveValue('TRK-9002');
    expect(screen.getByRole('textbox', { name: /^Driver name/ })).toHaveValue('Asha');
    expect(calls).toHaveLength(1);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Gate in$/ })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Gate in$/ }));
    await waitFor(() => {
      expect(calls).toHaveLength(2);
    });
    expect(calls[0]?.commandId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(calls[1]?.commandId).toBe(calls[0]?.commandId);
  });

  it('#123 TC4 shows vehicle, receipts, In at, status chip and waiting figures', async () => {
    const sample = createGateSample();
    const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] });
    renderGate({
      api,
      loadWaiting: async () => [sample.waitingStatus],
    });
    await waitReady();

    const row = (await screen.findByText('TRK-4471')).closest('tr') as HTMLElement;
    expect(within(row).getByText('ER-7701')).toBeInTheDocument();
    expect(within(row).getByRole('time')).toHaveAttribute('dateTime', sample.visit.gateInAt);
    expect(within(row).getByText('Waiting')).toBeInTheDocument();
    expect(within(row).getByText('01:00')).toBeInTheDocument();
    expect(within(row).getByText(/free/i)).toBeInTheDocument();
    expect(within(row).getByText(bdtText('300.00'))).toBeInTheDocument();
  });

  it('#123 TC4 shows No waiting terms and no amount when terms are absent', async () => {
    const sample = createGateSample();
    const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] });
    renderGate({
      api,
      loadWaiting: async () => [
        { ...sample.waitingStatus, terms: null, amount: null, chargeableMinutes: 0 },
      ],
    });
    await waitReady();

    const row = (await screen.findByText('TRK-4471')).closest('tr') as HTMLElement;
    expect(within(row).getByText('No waiting terms')).toBeInTheDocument();
    expect(within(row).queryByText(/BDT|৳/)).toBeNull();
  });

  it('#123 TC5 shows the empty state when nobody is on site', async () => {
    renderGate();
    await waitReady();
    expect(await screen.findByText('No vehicles on site')).toBeInTheDocument();
  });

  it('#123 TC6 gates out once and removes the row while the button stays disabled while sending', async () => {
    const sample = createGateSample();
    const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] });
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const realOut = api.recordGateOut.bind(api);
    const recordGateOut = vi.spyOn(api, 'recordGateOut').mockImplementation(async (command) => {
      await hold;
      return realOut(command);
    });
    renderGate({ api, loadWaiting: async () => [sample.waitingStatus] });
    await waitReady();

    const button = await screen.findByRole('button', { name: 'Gate out' });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    release();
    await waitFor(() => {
      expect(screen.queryByText('TRK-4471')).not.toBeInTheDocument();
    });
    expect(recordGateOut).toHaveBeenCalledTimes(1);
  });

  it('#123 TC7 hides the form without save and Gate out without edit', async () => {
    const sample = createGateSample();
    const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] });
    renderGate({
      api,
      canRecordGateIn: false,
      canRecordGateOut: false,
      loadWaiting: async () => [sample.waitingStatus],
    });
    await waitReady();

    expect(screen.queryByRole('heading', { name: 'New gate-in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gate out' })).not.toBeInTheDocument();
    expect(screen.getByText('TRK-4471')).toBeInTheDocument();
  });

  it('#123 TC11 runs the waiting loader on load, after gate-in, and on each interval', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const sample = createGateSample();
    const other: ExpectedReceiptChoice = {
      expectedReceiptId: '0199b2a0-7c31-7abc-8def-210000000002',
      expectedReceiptNumber: 'ER-7702',
      supplier: sample.choice.supplier,
    };
    const api = new MemoryGateApi({
      withSampleVisit: true,
      choices: [sample.choice, other],
    });
    const loadWaiting = vi.fn<LoadWaiting>(async () => [sample.waitingStatus]);
    renderGate({
      api,
      loadWaiting,
      expectedReceiptChoices: [sample.choice, other],
    });

    await waitReady();
    expect(loadWaiting).toHaveBeenCalled();
    const afterLoad = loadWaiting.mock.calls.length;

    await pickReceipt(other);
    fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
      target: { value: 'TRK-9003' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /^Driver name/ }), {
      target: { value: 'Asha' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));
    await waitFor(() => {
      expect(screen.getByText('TRK-9003')).toBeInTheDocument();
    });
    expect(loadWaiting.mock.calls.length).toBeGreaterThan(afterLoad);
    const afterGateIn = loadWaiting.mock.calls.length;

    await vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS);
    await waitFor(() => {
      expect(loadWaiting.mock.calls.length).toBeGreaterThan(afterGateIn);
    });
  });

  it('PERF-T11 TC2 a hidden gate screen asks for nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = new MemoryGateApi({ withSampleVisit: true });
    const onSite = vi.spyOn(api, 'onSite');
    renderGate({ api });
    await waitReady();
    expect(onSite).toHaveBeenCalledTimes(1);

    const setVisibility = (state: 'hidden' | 'visible') => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
    };
    setVisibility('hidden');
    try {
      await vi.advanceTimersByTimeAsync(3 * WAITING_REFRESH_MS);
      expect(onSite).toHaveBeenCalledTimes(1);

      setVisibility('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => {
        expect(onSite).toHaveBeenCalledTimes(2);
      });

      await vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS);
      await waitFor(() => {
        expect(onSite).toHaveBeenCalledTimes(3);
      });
    } finally {
      Reflect.deleteProperty(document, 'visibilityState');
    }
  });
});
