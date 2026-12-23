import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { qualityDecisionErrors } from '@loomtiq/contracts';
import {
  DispositionScreen,
  failedReceiptRequestSample,
  MemoryQualityApi,
  readyRequestSample,
  siblingRequestSample,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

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
    const api = new MemoryQualityApi([failedReceiptRequestSample, siblingRequestSample]);
    renderScreen({
      api,
      requestId: failedReceiptRequestSample.requestId,
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reject whole receipt' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/INSP-00005/)).toBeInTheDocument();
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
      failure: qualityDecisionErrors.receiptResultExists,
    });
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Record receipt result' }));
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    expect(await screen.findByText('This receipt already has a result.')).toBeInTheDocument();
  });
});
