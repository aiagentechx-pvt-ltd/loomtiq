import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  gateCommandErrors,
  type GateVisit,
  type OnSiteVisits,
  type WaitingStatus,
} from '@loomtiq/contracts';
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
        postings={props.postings}
        onOpenPostings={props.onOpenPostings}
        postingIssues={props.postingIssues}
        onRetryPosting={props.onRetryPosting}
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
  it('#1755 TC1 shows the failed postings of the branch under the title', async () => {
    const onOpenPostings = vi.fn();
    renderGate({ postings: { kind: 'ready', backlog: { failed: 2, pending: 0 } }, onOpenPostings });
    await waitReady();

    expect(screen.getByRole('alert')).toHaveTextContent('2 failed, 0 waiting');
    fireEvent.click(screen.getByRole('button', { name: 'Open runs' }));
    expect(onOpenPostings).toHaveBeenCalledTimes(1);
  });

  it('#1755 TC3 keeps the line of one vehicle beside the figures of the branch', async () => {
    const issue = {
      vehicleRef: 'TRK-2210',
      reason: 'The sign-in timed out',
      failedAt: '2026-12-19T07:44:00.000Z',
    };
    const onRetryPosting = vi.fn();
    renderGate({
      postings: { kind: 'ready', backlog: { failed: 1, pending: 0 } },
      postingIssues: [issue],
      onRetryPosting,
    });
    await waitReady();

    const [branchLine, vehicleLine] = screen.getAllByRole('alert');
    expect(branchLine).toHaveTextContent('1 failed, 0 waiting');
    expect(vehicleLine).toHaveTextContent('TRK-2210');
    fireEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    expect(onRetryPosting).toHaveBeenCalledWith(issue);
  });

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

/** Visits "TRK-n" with one receipt "ER-n" each, as two pages: the first has a next token. */
function twoPageApi() {
  const sample = createGateSample();
  const visitNumber = (n: number): GateVisit => ({
    ...sample.visit,
    id: `0199b2a0-7c31-7abc-8def-30000000000${n}`,
    vehicleRef: `TRK-${n}`,
    expectedReceipts: [{ id: `0199b2a0-7c31-7abc-8def-21000000000${n}`, number: `ER-${n}` }],
  });
  const firstPage: OnSiteVisits = {
    rows: [visitNumber(1), visitNumber(2)],
    nextPageToken: 'next',
    total: 3,
  };
  const secondPage: OnSiteVisits = { rows: [visitNumber(3)], nextPageToken: null, total: 3 };
  const api = new MemoryGateApi({ choices: [sample.choice] });
  const onSite = vi
    .spyOn(api, 'onSite')
    .mockImplementation(async (query) => (query?.pageToken === undefined ? firstPage : secondPage));
  return { api, onSite, firstPage, secondPage };
}

/** Renders the sample vehicle with the given waiting figures and returns its Status cell. */
async function sampleVisitStatusCell(
  waitingOf: (sample: ReturnType<typeof createGateSample>) => WaitingStatus,
): Promise<HTMLElement> {
  const sample = createGateSample();
  const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] });
  renderGate({ api, loadWaiting: async () => [waitingOf(sample)] });
  await waitReady();
  const row = (await screen.findByText('TRK-4471')).closest('tr') as HTMLElement;
  return within(row).getAllByRole('cell')[3] as HTMLElement;
}

describe('gate screen frame', () => {
  it('#725 TC1 shows the heading and the subtitle once', async () => {
    renderGate();
    await waitReady();

    expect(screen.getAllByRole('heading', { name: 'Gate entry' })).toHaveLength(1);
    expect(
      screen.getAllByText(
        'Scan the gate pass QR or type an expected receipt number. Tracking data pre-fills what it can.',
      ),
    ).toHaveLength(1);
  });

  it('#725 TC2 shows the count in the header of the Vehicles on site card', async () => {
    const { api } = twoPageApi();
    renderGate({ api });
    await waitReady();

    const header = screen.getByRole('heading', { name: 'Vehicles on site' }).parentElement;
    expect(header).not.toBeNull();
    expect(
      await within(header as HTMLElement).findByText('2 or more vehicles'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(header as HTMLElement).findByText('3 vehicles')).toBeInTheDocument();
  });

  it('#725 TC3 lists the columns in order and has no Waiting column', async () => {
    const sample = createGateSample();
    const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] });
    renderGate({ api });
    await waitReady();

    const table = await screen.findByRole('table', { name: 'Vehicles on site' });
    const names = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(names).toEqual(['Vehicle', 'Expected receipt', 'In at', 'Status', 'GIN', 'Actions']);
  });

  it('#725 TC4 shows the waiting figures inside the Status cell', async () => {
    const statusCell = await sampleVisitStatusCell((sample) => sample.waitingStatus);

    expect(within(statusCell).getByText('Waiting')).toBeInTheDocument();
    expect(within(statusCell).getByText('01:00')).toBeInTheDocument();
    expect(within(statusCell).getByText(/free/i)).toBeInTheDocument();
    expect(within(statusCell).getByText(bdtText('300.00'))).toBeInTheDocument();
  });

  it('#725 TC4 shows No waiting terms inside the Status cell when terms are absent', async () => {
    const statusCell = await sampleVisitStatusCell((sample) => ({
      ...sample.waitingStatus,
      terms: null,
      amount: null,
    }));

    expect(within(statusCell).getByText('No waiting terms')).toBeInTheDocument();
  });

  it('#725 TC5 shows only the time for a gate-in made today and the date for the sample visit', async () => {
    const sample = createGateSample();
    const other: ExpectedReceiptChoice = {
      expectedReceiptId: '0199b2a0-7c31-7abc-8def-210000000002',
      expectedReceiptNumber: 'ER-7702',
      supplier: sample.choice.supplier,
    };
    const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice, other] });
    renderGate({ api, expectedReceiptChoices: [sample.choice, other] });
    await waitReady();

    await pickReceipt(other);
    fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
      target: { value: 'TRK-9005' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /^Driver name/ }), {
      target: { value: 'Asha' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));

    const todayRow = (await screen.findByText('TRK-9005')).closest('tr') as HTMLElement;
    expect(within(todayRow).getByRole('time').textContent).toMatch(/^\d{2}:\d{2}$/);
    const sampleRow = screen.getByText('TRK-4471').closest('tr') as HTMLElement;
    expect(within(sampleRow).getByRole('time').textContent).toMatch(
      /^\d{1,2} \w{3} \d{4}, \d{2}:\d{2}$/,
    );
  });

  it('#725 TC6 says Not connected in the GIN cell of every row', async () => {
    const { api } = twoPageApi();
    renderGate({ api });
    await waitReady();

    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const ginCell = within(row).getAllByRole('cell')[4] as HTMLElement;
      expect(ginCell).toHaveTextContent('Not connected');
    }
    expect(screen.queryByText(/Posted|Failed/)).not.toBeInTheDocument();
  });
});

describe('gate screen pages', () => {
  it('#725 counts one vehicle on site in the singular', async () => {
    const sample = createGateSample();
    const api = new MemoryGateApi({ choices: [sample.choice] });
    vi.spyOn(api, 'onSite').mockResolvedValue({
      rows: [sample.visit],
      nextPageToken: null,
      total: 1,
    });
    renderGate({ api });
    await waitReady();
    expect(await screen.findByText('1 vehicle')).toBeInTheDocument();
  });

  it('PICK-08 TC6 shows Load more, adds the rows and reads waiting figures for them only', async () => {
    const { api, onSite, firstPage, secondPage } = twoPageApi();
    const loadWaiting = vi.fn<LoadWaiting>(async () => []);
    renderGate({ api, loadWaiting });
    await waitReady();

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('TRK-3')).toBeInTheDocument();
    expect(screen.getByText('TRK-1')).toBeInTheDocument();
    expect(onSite).toHaveBeenLastCalledWith({ pageToken: 'next' });
    expect(loadWaiting).toHaveBeenNthCalledWith(1, [
      ...firstPage.rows.flatMap((visit) => visit.expectedReceipts.map((receipt) => receipt.id)),
    ]);
    expect(loadWaiting).toHaveBeenLastCalledWith(
      secondPage.rows.flatMap((visit) => visit.expectedReceipts.map((receipt) => receipt.id)),
    );
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('#703 a failed next page keeps the vehicles shown and offers Try again', async () => {
    const { api, onSite, firstPage, secondPage } = twoPageApi();
    onSite.mockImplementation(async (query) => {
      if (query?.pageToken === undefined) return firstPage;
      throw new Error('offline');
    });
    renderGate({ api, loadWaiting: vi.fn<LoadWaiting>(async () => []) });
    await waitReady();

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(
      await screen.findByText('More rows could not be loaded', { exact: false }),
    ).toBeInTheDocument();
    expect(screen.getByText('TRK-1')).toBeInTheDocument();
    onSite.mockImplementation(async (query) =>
      query?.pageToken === undefined ? firstPage : secondPage,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('TRK-3')).toBeInTheDocument();
  });

  it('#703 a next page that fails while page 1 is read again does not bring back the old list', async () => {
    const { api, onSite, firstPage } = twoPageApi();
    let rejectNextPage: (reason: Error) => void = () => undefined;
    let answerReload: (page: OnSiteVisits) => void = () => undefined;
    let pageOneReads = 0;
    onSite.mockImplementation((query) => {
      if (query?.pageToken !== undefined) {
        return new Promise<OnSiteVisits>((_, reject) => {
          rejectNextPage = reject;
        });
      }
      pageOneReads += 1;
      if (pageOneReads === 1) return Promise.resolve(firstPage);
      return new Promise<OnSiteVisits>((resolve) => {
        answerReload = resolve;
      });
    });
    const sample = createGateSample();
    const screenWith = (loadWaiting: LoadWaiting) => (
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <GateScreen
          api={api}
          expectedReceiptChoices={[sample.choice]}
          loadWaiting={loadWaiting}
          canRecordGateIn
          canRecordGateOut
        />
      </UiKitProvider>
    );
    const view = render(screenWith(async () => []));
    await waitReady();
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    // A new loadWaiting reads page 1 again in full: the list shows loading.
    view.rerender(screenWith(async () => []));
    await waitFor(() => {
      expect(screen.queryByText('TRK-1')).toBeNull();
    });
    rejectNextPage(new Error('offline'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText('TRK-1')).toBeNull();
    expect(screen.queryByText('More rows could not be loaded', { exact: false })).toBeNull();

    answerReload(firstPage);
    expect(await screen.findByText('TRK-1')).toBeInTheDocument();
    expect(screen.queryByText('More rows could not be loaded', { exact: false })).toBeNull();
  });

  it('PICK-08 TC7 counts "or more" while another page exists and the plain count when complete', async () => {
    const { api } = twoPageApi();
    renderGate({ api });
    await waitReady();

    expect(await screen.findByText('2 or more vehicles')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('3 vehicles')).toBeInTheDocument();
    expect(screen.queryByText(/or more/)).not.toBeInTheDocument();
  });

  it('PICK-08 TC8 the refresh and a gate-out reload from page 1 and drop the added pages', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { api } = twoPageApi();
    vi.spyOn(api, 'recordGateOut').mockResolvedValue({
      ok: true,
      visit: {
        commandId: '0199b2a0-7c31-7abc-8def-000000000090',
        gateVisitId: '0199b2a0-7c31-7abc-8def-300000000001',
        gateInAt: '2026-12-01T07:00:00.000Z',
        gateOutAt: '2026-12-01T09:00:00.000Z',
      },
    });
    renderGate({ api });
    await waitReady();

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('TRK-3')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS);
    await waitFor(() => {
      expect(screen.queryByText('TRK-3')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('TRK-3')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Gate out' })[0] as HTMLElement);
    await waitFor(() => {
      expect(screen.queryByText('TRK-3')).not.toBeInTheDocument();
    });
    expect(screen.getByText('TRK-1')).toBeInTheDocument();
  });

  it('PICK-08 TC8 a page asked for during a refresh that finishes first does not bring back a gated-out vehicle', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { api, firstPage, secondPage } = twoPageApi();
    const [stayer, leaver] = firstPage.rows;
    if (!stayer || !leaver) throw new Error('the first page has two visits');
    const arrived: GateVisit = {
      ...stayer,
      id: '0199b2a0-7c31-7abc-8def-300000000009',
      vehicleRef: 'TRK-NEW',
    };
    let refreshed = false;
    let releasePageTwo!: () => void;
    const pageTwoHeld = new Promise<void>((resolve) => {
      releasePageTwo = resolve;
    });
    vi.spyOn(api, 'onSite').mockImplementation(async (query) => {
      if (query?.pageToken === undefined) {
        return refreshed ? { rows: [stayer, arrived], nextPageToken: null, total: 2 } : firstPage;
      }
      await pageTwoHeld;
      return secondPage;
    });
    renderGate({ api });
    await waitReady();

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    refreshed = true;
    await vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS);
    expect(await screen.findByText('TRK-NEW')).toBeInTheDocument();
    releasePageTwo();

    await waitFor(() => {
      expect(screen.queryByText('TRK-2')).not.toBeInTheDocument();
    });
    expect(screen.queryByText('TRK-3')).not.toBeInTheDocument();
    expect(screen.getByText('TRK-NEW')).toBeInTheDocument();
    expect(screen.getByText('TRK-1')).toBeInTheDocument();
  });

  it('PICK-08 TC8 a failed page after a refresh leaves the list usable', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { api, firstPage } = twoPageApi();
    let failPageTwo!: () => void;
    const pageTwoHeld = new Promise<void>((_resolve, reject) => {
      failPageTwo = () => {
        reject(new Error('page 2 failed'));
      };
    });
    vi.spyOn(api, 'onSite').mockImplementation(async (query) => {
      if (query?.pageToken === undefined) return firstPage;
      return pageTwoHeld.then(() => firstPage);
    });
    renderGate({ api });
    await waitReady();

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS);
    failPageTwo();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Load more' })).not.toBeDisabled();
    });
    expect(screen.getByText('TRK-1')).toBeInTheDocument();
  });
});
