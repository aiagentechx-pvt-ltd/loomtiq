import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectionErrors, startInspectionSchema, type WorklistRow } from '@loomtiq/contracts';
import { InspectorWorklist, MemoryInspectionApi, MemoryQualityReadApi } from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const fullPage = 100;

afterEach(cleanup);

async function sampleRowIn(state: WorklistRow['state'], number: string): Promise<WorklistRow> {
  const page = await new MemoryQualityReadApi().worklist({ pageSize: fullPage });
  const row = page.rows.find((candidate) => candidate.state === state);
  if (!row) {
    throw new Error(`The sample has no ${state} request.`);
  }
  return { ...row, number, version: 1 };
}

function renderInspecting(
  api: MemoryQualityReadApi,
  inspectionApi: MemoryInspectionApi,
  options: { canInspect?: boolean; onOpenInspection?: (row: WorklistRow) => void } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC">
      <InspectorWorklist
        api={api}
        onOpenRequest={vi.fn()}
        canInspect={options.canInspect ?? true}
        onOpenInspection={options.onOpenInspection ?? vi.fn()}
        inspectionApi={inspectionApi}
      />
    </UiKitProvider>,
  );
}

function cardOf(number: string): HTMLElement {
  const card = screen.getByRole('button', { name: number }).closest('article');
  if (!card) {
    throw new Error(`The request ${number} has no card.`);
  }
  return card;
}

async function boardLoaded() {
  await waitFor(() => {
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });
}

async function openStartDialog(number: string) {
  fireEvent.click(within(cardOf(number)).getByRole('button', { name: 'Start' }));
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByLabelText('Standard');
  return dialog;
}

describe('starting an inspection from the worklist', () => {
  it('#956 TC1 shows Start on a ready card only with the right to inspect', async () => {
    const row = await sampleRowIn('ready', 'QR-READY');
    const { unmount } = renderInspecting(
      new MemoryQualityReadApi([row]),
      new MemoryInspectionApi(),
    );
    await boardLoaded();
    expect(within(cardOf('QR-READY')).getByRole('button', { name: 'Start' })).toBeEnabled();
    unmount();

    renderInspecting(new MemoryQualityReadApi([row]), new MemoryInspectionApi(), {
      canInspect: false,
    });
    await boardLoaded();

    expect(within(cardOf('QR-READY')).queryByRole('button', { name: 'Start' })).toBeNull();
  });

  it('#956 TC2 starts with a body that passes the contract, and a retry reuses the command id', async () => {
    const row = await sampleRowIn('ready', 'QR-START');
    const inspectionApi = new MemoryInspectionApi();
    const start = vi.spyOn(inspectionApi, 'startInspection');
    start.mockResolvedValueOnce({ ok: false, failure: inspectionErrors.requestNotReady });
    renderInspecting(new MemoryQualityReadApi([row]), inspectionApi);
    await boardLoaded();

    const dialog = await openStartDialog('QR-START');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));

    expect(
      await within(dialog).findByText(inspectionErrors.requestNotReady.message),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Start$/ }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(start).toHaveBeenCalledTimes(2);
    const [first, second] = start.mock.calls.map(([command]) => command);
    expect(startInspectionSchema.safeParse(first).success).toBe(true);
    expect(first).toMatchObject({ requestId: row.requestId, standardCode: 'standard_a' });
    expect(second?.commandId).toBe(first?.commandId);
  });

  it('#956 TC3 shows the progress line and Continue on an in-progress card', async () => {
    const started = await sampleRowIn('in_progress', 'QR-PROGRESS');
    const row = { ...started, inspection: { unitsFinished: 3, unitsTotal: 40 } };
    const onOpenInspection = vi.fn();
    renderInspecting(new MemoryQualityReadApi([row]), new MemoryInspectionApi(), {
      onOpenInspection,
    });
    await boardLoaded();

    const card = within(cardOf('QR-PROGRESS'));
    expect(card.getByText('Inspected 3 of 40')).toBeInTheDocument();
    fireEvent.click(card.getByRole('button', { name: 'Continue' }));

    expect(onOpenInspection).toHaveBeenCalledWith(row);
  });
});
