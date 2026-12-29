import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectionErrors, type InspectionRun, type WorklistRow } from '@loomtiq/contracts';
import {
  InspectorWorklist,
  MemoryInspectionApi,
  MemoryQualityReadApi,
  readyRequestSample,
  sampledRunSample,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const first: WorklistRow = { ...readyRequestSample, number: 'INSP-1', state: 'decided' };
const second: WorklistRow = {
  ...readyRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000002',
  number: 'INSP-2',
  previousRequestId: first.requestId,
  round: 2,
};

const earlierRun: InspectionRun = {
  ...sampledRunSample,
  standard: { ...sampledRunSample.standard, code: 'standard_b', label: 'Standard B' },
};

async function showWorklist({
  row = second,
  run = earlierRun,
  isFirstUnreadable = false,
}: { row?: WorklistRow; run?: InspectionRun | null; isFirstUnreadable?: boolean } = {}) {
  const inspectionApi = new MemoryInspectionApi();
  const api = new MemoryQualityReadApi([first, row]);
  if (isFirstUnreadable) {
    vi.spyOn(api, 'request').mockRejectedValue(new Error('The server did not answer.'));
  }
  const readRun = vi.spyOn(inspectionApi, 'run').mockResolvedValue(run);
  const start = vi.spyOn(inspectionApi, 'startInspection');
  render(
    <UiKitProvider timeZone="UTC">
      <InspectorWorklist
        api={api}
        onOpenRequest={vi.fn()}
        canInspect
        onOpenInspection={vi.fn()}
        inspectionApi={inspectionApi}
      />
    </UiKitProvider>,
  );
  const title = await screen.findByRole('button', { name: row.number });
  const article = title.closest('article');
  if (article === null) throw new Error(`The request ${row.number} has no card.`);
  return { card: within(article), readRun, start };
}

async function openStart(options: Parameters<typeof showWorklist>[0] = {}) {
  const shown = await showWorklist(options);
  await userEvent.click(shown.card.getByRole('button', { name: 'Start' }));
  return { ...shown, dialog: within(await screen.findByRole('dialog')) };
}

describe('a further round on the worklist', () => {
  it('#2076 TC1 shows the round and the request it follows', async () => {
    const { card } = await showWorklist();
    expect(card.getByText('Round 2')).toBeVisible();
    expect(await card.findByText('Follows INSP-1')).toBeVisible();
  });

  it('#2076 TC1 names the round alone when the request it follows cannot be read', async () => {
    const { card } = await showWorklist({ isFirstUnreadable: true });
    expect(card.getByText('Round 2')).toBeVisible();
    expect(card.queryByText(/^Follows/)).toBeNull();
    expect(card.getByRole('button', { name: 'Start' })).toBeEnabled();
  });

  it.each([
    ['no round', undefined],
    ['round 1', 1],
  ])('#2076 TC2 shows neither for %s', async (_case, round) => {
    const { card } = await showWorklist({ row: { ...second, round } });
    expect(card.queryByText(/^Round/)).toBeNull();
    expect(card.queryByText(/^Follows/)).toBeNull();
  });

  it('#2076 TC3 starts with the standard of the earlier round and offers no other', async () => {
    const { dialog, readRun, start } = await openStart();
    expect(
      await dialog.findByText('Standard: Standard B, as in the earlier round'),
    ).toBeInTheDocument();
    expect(dialog.queryByRole('combobox')).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(start.mock.calls[0]?.[0]).toMatchObject({
      requestId: second.requestId,
      standardCode: 'standard_b',
    });
    expect(readRun).toHaveBeenCalledWith(first.requestId);
  });

  it('#2076 TC4 says that the earlier standard cannot be read, and sends nothing', async () => {
    const { dialog, start } = await openStart({ run: null });
    expect(
      await dialog.findByText('The standard of the earlier round could not be loaded.'),
    ).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Start' })).toBeDisabled();
    expect(start).not.toHaveBeenCalled();
  });

  it('#2076 TC5 offers the choice for a request that follows an adjusted lot', async () => {
    const { dialog, readRun } = await openStart({ row: { ...second, round: 1 } });
    expect(await dialog.findByRole('combobox', { name: 'Standard' })).toBeInTheDocument();
    expect(readRun).not.toHaveBeenCalled();
  });

  it('#2076 TC6 shows the words of a refused standard', async () => {
    const { dialog, start } = await openStart();
    start.mockResolvedValueOnce({ ok: false, failure: inspectionErrors.standardFixedByRound });
    await dialog.findByText(/^Standard: /);
    await userEvent.click(dialog.getByRole('button', { name: 'Start' }));
    expect(
      await dialog.findByText(inspectionErrors.standardFixedByRound.message),
    ).toBeInTheDocument();
  });
});
