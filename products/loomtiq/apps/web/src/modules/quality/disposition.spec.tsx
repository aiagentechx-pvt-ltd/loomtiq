import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dispositionMessages, qualityDecisionErrors } from '@loomtiq/contracts';
import {
  decidedRequestSample,
  DispositionScreen,
  MemoryQualityApi,
  readyRequestSample,
  type QualityDecisionApi,
} from '@loomtiq/quality/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

afterEach(cleanup);

function renderScreen(options: {
  api?: QualityDecisionApi;
  requestId?: string;
  canDecide?: boolean;
  colorScheme?: UiKitProviderProps['colorScheme'];
}) {
  const onDecided = vi.fn();
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <DispositionScreen
        api={options.api ?? new MemoryQualityApi()}
        requestId={options.requestId ?? readyRequestSample.requestId}
        canDecide={options.canDecide ?? true}
        onDecided={onDecided}
      />
    </UiKitProvider>,
  );
  return { ...view, onDecided };
}

describe('disposition screen', () => {
  it('QA-T01b TC1 shows the request summary with the lot quantity and unit as received', async () => {
    renderScreen({});
    expect(
      await screen.findByRole('heading', { name: 'Inspection · INSP-00001' }),
    ).toBeInTheDocument();
    const summary = screen.getByRole('region', { name: 'Request summary' });
    expect(within(summary).getByText('INSP-00001')).toBeInTheDocument();
    expect(within(summary).getByText('ITEM-100 Steel bolt M8')).toBeInTheDocument();
    expect(within(summary).getByText('SUP-001 First Supplier')).toBeInTheDocument();
    expect(within(summary).getByText('LOT-7, 12.500 KG')).toBeInTheDocument();
    expect(within(summary).getByText('Ready')).toBeInTheDocument();
  });

  it('QA-T01b TC1 shows loading, an error and not found', async () => {
    const { unmount } = renderScreen({ requestId: 'no-such-request' });
    expect(await screen.findByText('This inspection request was not found.')).toBeInTheDocument();
    unmount();
    const failing = new MemoryQualityApi();
    vi.spyOn(failing, 'request').mockRejectedValue(new Error('down'));
    renderScreen({ api: failing });
    expect(
      await screen.findByText('The inspection request could not be loaded.'),
    ).toBeInTheDocument();
  });

  it('QA-T01b TC2 releases once and tells the host', async () => {
    const api = new MemoryQualityApi();
    const decide = vi.spyOn(api, 'decide');
    const { onDecided } = renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Release' }));
    expect(await screen.findByText('Released')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
    expect(onDecided).toHaveBeenCalledTimes(1);
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it('QA-T01b TC3 refuses a reject with no reason and rejects with one', async () => {
    const api = new MemoryQualityApi();
    const decide = vi.spyOn(api, 'decide');
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reject' }));
    await user.click(screen.getByRole('button', { name: 'Confirm reject' }));
    expect(await screen.findByText(dispositionMessages.rejectNeedsReason)).toBeInTheDocument();
    expect(decide).not.toHaveBeenCalled();
    await user.type(
      screen.getByRole('textbox', { name: /Reason for rejecting/ }),
      'Failed the visual check',
    );
    await user.click(screen.getByRole('button', { name: 'Confirm reject' }));
    expect(await screen.findByText('Rejected')).toBeInTheDocument();
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it('QA-T01b TC4 offers no buttons for a decided request or a user without the right', async () => {
    const decided = renderScreen({ requestId: decidedRequestSample.requestId });
    expect(await screen.findByText('This request has already been decided.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
    decided.unmount();
    renderScreen({ canDecide: false });
    expect(
      await screen.findByRole('heading', { name: 'Inspection · INSP-00001' }),
    ).toBeInTheDocument();
    const summary = screen.getByRole('region', { name: 'Request summary' });
    expect(within(summary).getByText('INSP-00001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });

  it('QA-T01b TC5 shows the message of a request that is not ready', async () => {
    const api = new MemoryQualityApi();
    vi.spyOn(api, 'decide').mockResolvedValue({
      ok: false,
      failure: qualityDecisionErrors.requestNotReady,
    });
    renderScreen({ api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Release' }));
    expect(
      await screen.findByText(qualityDecisionErrors.requestNotReady.message),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Release' })).toBeEnabled());
  });

  it.each(['light', 'dark'] as const)('QA-T01b TC7 has no axe violations in %s', async (scheme) => {
    const { container } = renderScreen({ colorScheme: scheme });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reject' }));
    await screen.findByRole('textbox', { name: /Reason for rejecting/ });
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
