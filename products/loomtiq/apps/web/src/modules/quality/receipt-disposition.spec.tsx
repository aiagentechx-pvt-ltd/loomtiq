import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DispositionScreen,
  decidedRequestSample,
  failedReceiptRequestSample,
  MemoryQualityApi,
  passedReceiptRequestSample,
  readyRequestSample,
  siblingRequestSample,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const PAGES_OF_REQUESTS = 120;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderScreen(options: { api: MemoryQualityApi; requestId?: string; canDecide?: boolean }) {
  const onDecided = vi.fn();
  render(
    <UiKitProvider timeZone="UTC">
      <DispositionScreen
        api={options.api}
        requestId={options.requestId ?? readyRequestSample.requestId}
        canDecide={options.canDecide ?? true}
        onDecided={onDecided}
      />
    </UiKitProvider>,
  );
  return { onDecided };
}

describe('#1006 receipt on the decision screen', () => {
  it('#1006 TC1 shows the failed receipt banner and turns Release off', async () => {
    renderScreen({
      api: new MemoryQualityApi([failedReceiptRequestSample]),
      requestId: failedReceiptRequestSample.requestId,
    });
    expect(await screen.findByText(/Nothing of this receipt can be released/)).toBeInTheDocument();
    expect(screen.getByText(/Failed inspection/)).toBeInTheDocument();
    const reason = 'This receipt failed, so it cannot be released.';
    const row = await screen.findByRole('radio', { name: /Release the lot/ });
    expect(row).toHaveAccessibleDescription(new RegExp(reason));
    await userEvent.setup().click(row);
    const release = screen.getByRole('button', { name: 'Release' });
    expect(release).toBeDisabled();
    expect(release).toHaveAccessibleDescription(reason);
  });

  it('#1006 TC2 records a receipt result and refreshes the banner', async () => {
    const api = new MemoryQualityApi([readyRequestSample]);
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Record receipt result' }));
    await user.click(await screen.findByRole('radio', { name: 'Fail' }));
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    expect(await screen.findByText(/Nothing of this receipt can be released/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record receipt result' })).not.toBeInTheDocument();
  });

  it('#1006 TC3 lists undecided requests before rejecting the whole receipt', async () => {
    const api = new MemoryQualityApi([
      failedReceiptRequestSample,
      siblingRequestSample,
      { ...decidedRequestSample, receipt: failedReceiptRequestSample.receipt },
    ]);
    renderScreen({
      api,
      requestId: failedReceiptRequestSample.requestId,
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reject whole receipt' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/INSP-00005/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/INSP-00002/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Reject whole receipt' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it('#1006 TC4 shows the banner without record or reject when the user may not save', async () => {
    renderScreen({
      api: new MemoryQualityApi([failedReceiptRequestSample]),
      requestId: failedReceiptRequestSample.requestId,
      canDecide: false,
    });
    expect(await screen.findByText(/Nothing of this receipt can be released/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record receipt result' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject whole receipt' })).not.toBeInTheDocument();
  });

  it('#1006 TC5 shows catalogue text for a receipt command refusal', async () => {
    const api = new MemoryQualityApi([readyRequestSample]);
    vi.spyOn(api, 'recordReceiptResult').mockResolvedValue({
      ok: false,
      failure: {
        code: 'receipt_result_exists',
        message: 'server words',
        fields: [{ field: 'receipt', message: 'server words GR-1' }],
      },
    });
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Record receipt result' }));
    await user.click(await screen.findByRole('radio', { name: 'Pass' }));
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    expect(
      await screen.findByText('This receipt already has a result (GR-1).'),
    ).toBeInTheDocument();
    expect(screen.queryByText('server words')).not.toBeInTheDocument();
  });

  it('#1006 TC5 shows catalogue text when nothing of the receipt can be rejected', async () => {
    const api = new MemoryQualityApi([failedReceiptRequestSample, siblingRequestSample]);
    vi.spyOn(api, 'rejectReceipt').mockResolvedValue({
      ok: false,
      failure: {
        code: 'receipt_nothing_to_reject',
        message: 'server words',
        fields: [{ field: 'receipt', message: 'server words GR-SAMPLE-1' }],
      },
    });
    renderScreen({ api, requestId: failedReceiptRequestSample.requestId });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reject whole receipt' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Reject whole receipt' }));
    expect(
      await screen.findByText('Every request of receipt GR-SAMPLE-1 is already decided.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('server words')).not.toBeInTheDocument();
  });

  it('#1006 TC5 shows catalogue text when a decide is refused because the receipt failed', async () => {
    const api = new MemoryQualityApi([readyRequestSample]);
    vi.spyOn(api, 'decide').mockResolvedValue({
      ok: false,
      failure: {
        code: 'receipt_result_failed',
        message: 'server words',
        fields: [{ field: 'action', message: 'server words GR-SAMPLE-1' }],
      },
    });
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Release' }));
    expect(
      await screen.findByText('This receipt failed, so it cannot be released (GR-SAMPLE-1).'),
    ).toBeInTheDocument();
    expect(screen.queryByText('server words')).not.toBeInTheDocument();
  });

  it('#1006 a passed receipt shows a neutral banner and leaves Release enabled', async () => {
    renderScreen({
      api: new MemoryQualityApi([passedReceiptRequestSample]),
      requestId: passedReceiptRequestSample.requestId,
    });
    expect(await screen.findByText(/This receipt passed/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing of this receipt can be released/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Release' })).toBeEnabled();
  });

  it('#1006 rule 11 reuses the same command id when the receipt result outcome is unknown', async () => {
    const api = new MemoryQualityApi([readyRequestSample]);
    const record = vi.spyOn(api, 'recordReceiptResult');
    record.mockRejectedValueOnce(new Error('outcome unknown'));
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Record receipt result' }));
    await user.click(await screen.findByRole('radio', { name: 'Pass' }));
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    expect(
      await screen.findByText('The result is not known. Press again: sending it again is safe.'),
    ).toBeInTheDocument();
    // The button still carries its leaving spinner, so its name is "loading Save result".
    await user.click(screen.getByRole('button', { name: /Save result$/ }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(2));
    expect(record.mock.calls[1]?.[0]).toEqual(record.mock.calls[0]?.[0]);
  });

  it('#1006 TC9 the reject dialog reads every page of the receipt', async () => {
    const many = Array.from({ length: PAGES_OF_REQUESTS }, (_, index) => ({
      ...siblingRequestSample,
      requestId: `0199b2a0-7c31-7abc-8def-0100000${String(10000 + index)}`,
      number: `INSP-9${String(1000 + index)}`,
    }));
    const api = new MemoryQualityApi([failedReceiptRequestSample, ...many]);
    renderScreen({ api, requestId: failedReceiptRequestSample.requestId });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Reject whole receipt' }));
    const dialog = await screen.findByRole('dialog');
    const lastNumber = many[many.length - 1]?.number ?? '';
    expect(await within(dialog).findByText(new RegExp(lastNumber))).toBeInTheDocument();
  });

  it('#1006 TC10 a request that is not ready blocks rejecting the whole receipt', async () => {
    const api = new MemoryQualityApi([
      failedReceiptRequestSample,
      { ...siblingRequestSample, state: 'in_progress' },
    ]);
    renderScreen({ api, requestId: failedReceiptRequestSample.requestId });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Reject whole receipt' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(/INSP-00005 needs a decision state first/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'Decide or move these requests first; then the receipt can be rejected.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Reject whole receipt' })).toBeDisabled();
  });

  it('#1006 TC11 says why when every request of the receipt is already decided', async () => {
    const api = new MemoryQualityApi([
      { ...failedReceiptRequestSample, state: 'decided' },
      { ...siblingRequestSample, state: 'decided' },
    ]);
    renderScreen({ api, requestId: failedReceiptRequestSample.requestId });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Reject whole receipt' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText('Every request of this receipt is already decided.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Reject whole receipt' })).toBeDisabled();
  });

  it('#1006 TC12 a failed receipt turns Partial release off with the receipt reason', async () => {
    renderScreen({
      api: new MemoryQualityApi([failedReceiptRequestSample]),
      requestId: failedReceiptRequestSample.requestId,
    });
    const partial = await screen.findByRole('radio', { name: /Partial release/ });
    expect(partial).toBeDisabled();
    expect(partial).toHaveAccessibleDescription(/This receipt failed, so it cannot be released\./);
  });
});
