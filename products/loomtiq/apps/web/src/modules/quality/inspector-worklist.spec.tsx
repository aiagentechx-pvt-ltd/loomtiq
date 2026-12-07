import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorklistRow } from '@loomtiq/contracts';
import { InspectorWorklist, MemoryQualityReadApi, type QualityReadApi } from '@loomtiq/quality/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

const fullPage = 100;
const columnPageSize = 20;
const readyRequestCount = 25;

const boardColumns = [
  { state: 'requested', word: 'Material requested' },
  { state: 'ready', word: 'Ready' },
  { state: 'in_progress', word: 'In progress' },
  { state: 'awaiting_decision', word: 'Awaiting decision' },
] as const;

afterEach(cleanup);

function renderWorklist(
  api: QualityReadApi,
  onOpenRequest = vi.fn(),
  colorScheme: UiKitProviderProps['colorScheme'] = 'light',
) {
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <InspectorWorklist api={api} onOpenRequest={onOpenRequest} />
    </UiKitProvider>,
  );
  return { ...view, onOpenRequest };
}

async function sampleRows() {
  const page = await new MemoryQualityReadApi().worklist({ pageSize: fullPage });
  return page.rows;
}

async function sampleRowIn(state: WorklistRow['state']): Promise<WorklistRow> {
  const row = (await sampleRows()).find((candidate) => candidate.state === state);
  if (!row) {
    throw new Error(`The sample has no ${state} request.`);
  }
  return row;
}

function columnOf(word: string): HTMLElement {
  return screen.getByRole('region', { name: new RegExp(`^${word}( \\d+)?$`) });
}

/** The sum of the four counts in the column headings. */
function headingCounts(): number {
  return screen
    .getAllByRole('heading')
    .reduce((sum, heading) => sum + Number(heading.textContent?.match(/\d+$/)?.[0] ?? 0), 0);
}

async function boardLoaded() {
  await waitFor(() => {
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });
}

/** `count` ready requests, numbered so each is told apart. */
async function manyReady(count: number): Promise<WorklistRow[]> {
  const template = await sampleRowIn('ready');
  return Array.from({ length: count }, (_, index) => ({
    ...template,
    requestId: `${template.requestId.slice(0, -4)}${String(1000 + index)}`,
    number: `QR-READY-${String(index)}`,
  }));
}

describe('inspector worklist', () => {
  it('QA-T09 TC1 shows four columns in order, each with its count and no heading of its own', async () => {
    const rows = await sampleRows();
    renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();

    const headings = screen.getAllByRole('heading').map((heading) => heading.textContent);
    expect(headings).toHaveLength(boardColumns.length);
    boardColumns.forEach(({ state, word }, index) => {
      const count = rows.filter((row) => row.state === state).length;
      expect(count).toBeGreaterThan(0);
      expect(headings[index]).toBe(`${word} ${String(count)}`);
    });
  });

  it('QA-T09 TC2 puts each request in its own state column, with what the inspector needs and without what is missing', async () => {
    const sample = await sampleRowIn('ready');
    const full: WorklistRow = {
      ...sample,
      isOverdue: true,
      lot: { code: 'LOT-9', quantity: { value: '12.500', unit: 'KGM' } },
    };
    const bare: WorklistRow = {
      ...sample,
      requestId: `${sample.requestId.slice(0, -4)}9999`,
      number: 'QR-BARE',
      supplier: null,
      dueDate: null,
    };
    const requested: WorklistRow = {
      ...sample,
      requestId: `${sample.requestId.slice(0, -4)}8888`,
      number: 'QR-REQUESTED',
      state: 'requested',
    };
    renderWorklist(new MemoryQualityReadApi([full, bare, requested]));
    await boardLoaded();

    const ready = within(columnOf('Ready'));
    expect(ready.getByRole('button', { name: full.number })).toBeInTheDocument();
    expect(ready.getByRole('button', { name: 'QR-BARE' })).toBeInTheDocument();
    expect(ready.queryByRole('button', { name: 'QR-REQUESTED' })).not.toBeInTheDocument();
    expect(
      within(columnOf('Material requested')).getByRole('button', { name: 'QR-REQUESTED' }),
    ).toBeInTheDocument();

    const card = ready.getByRole('button', { name: full.number }).closest('article');
    if (!card) {
      throw new Error('The request has no card.');
    }
    expect(card).toHaveTextContent('Overdue');
    expect(card).toHaveTextContent('LOT-9 12.500 kg');
    expect(card).toHaveTextContent(`${full.item.code} ${full.item.name}`);
    expect(card).toHaveTextContent(full.supplier?.name ?? 'no supplier');
    expect(card).toHaveTextContent('Due 3 Dec 2026');

    const bareCard = ready.getByRole('button', { name: 'QR-BARE' }).closest('article');
    expect(bareCard).not.toHaveTextContent('Due');
    expect(bareCard).not.toHaveTextContent('—');
  });

  it('QA-T09 TC3 shows the inspector on an In progress card', async () => {
    const started = await sampleRowIn('in_progress');
    renderWorklist(new MemoryQualityReadApi([started]));
    await boardLoaded();

    const card = within(columnOf('In progress')).getByRole('button', { name: started.number });
    expect(card.closest('article')).toHaveTextContent(started.inspector?.name ?? 'no inspector');
  });

  it('QA-T09 TC4 loads the next page of one column only', async () => {
    const api = new MemoryQualityReadApi([
      ...(await manyReady(readyRequestCount)),
      await sampleRowIn('requested'),
    ]);
    renderWorklist(api);
    await boardLoaded();
    const requestedBefore = within(columnOf('Material requested')).getAllByRole('article');

    const ready = within(columnOf('Ready'));
    expect(ready.getAllByRole('article')).toHaveLength(columnPageSize);
    fireEvent.click(ready.getByRole('button', { name: 'Load more' }));

    await waitFor(() => {
      expect(ready.getAllByRole('article')).toHaveLength(readyRequestCount);
    });
    expect(ready.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(within(columnOf('Material requested')).getAllByRole('article')).toEqual(requestedBefore);
  });

  it('QA-T09 TC5 narrows every column by search and kind, and the counts follow', async () => {
    const rows = await sampleRows();
    const boardRows = rows.filter((row) =>
      boardColumns.some((column) => column.state === row.state),
    );
    const searched = boardRows.filter((row) => row.item.code === rows[0]?.item.code);
    renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();

    fireEvent.change(screen.getByLabelText('Search item, lot code'), {
      target: { value: rows[0]?.item.code ?? '' },
    });
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(searched.length);
    });
    expect(searched.length).toBeLessThan(boardRows.length);
    expect(headingCounts()).toBe(searched.length);

    fireEvent.change(screen.getByLabelText('Search item, lot code'), { target: { value: '' } });
    fireEvent.mouseDown(screen.getByLabelText('Kind'));
    fireEvent.click(await screen.findByTitle('Retest'));
    const retests = boardRows.filter((row) => row.kind === 'retest');
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(retests.length);
    });
    expect(retests.length).toBeLessThan(boardRows.length);
    expect(headingCounts()).toBe(retests.length);
  });

  it('QA-T09 TC6 says nothing matches and Clear filters restores the board', async () => {
    renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();

    fireEvent.change(screen.getByLabelText('Search item, lot code'), {
      target: { value: 'no such item' },
    });
    expect(await screen.findByText('No inspection requests match.')).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      expect(screen.getAllByRole('region')).toHaveLength(boardColumns.length);
    });
    expect(screen.getByLabelText('Search item, lot code')).toHaveValue('');
  });

  it('QA-T09 TC7 opens a request from its number, once', async () => {
    const ready = await sampleRowIn('ready');
    const { onOpenRequest } = renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();

    fireEvent.click(within(columnOf('Ready')).getByRole('button', { name: ready.number }));

    expect(onOpenRequest).toHaveBeenCalledTimes(1);
    expect(onOpenRequest).toHaveBeenCalledWith(ready);
  });

  it('QA-T09 TC8 fails one column with Retry and leaves the other three', async () => {
    let failReady = true;
    const api = new MemoryQualityReadApi();
    const read = api.worklist.bind(api);
    vi.spyOn(api, 'worklist').mockImplementation((query) =>
      query.state === 'ready' && query.pageToken === undefined && failReady
        ? Promise.reject(new Error('The service is down.'))
        : read(query),
    );
    renderWorklist(api);

    expect(
      await within(columnOf('Ready')).findByText('Inspection requests could not be loaded.'),
    ).toBeInTheDocument();
    for (const word of ['Material requested', 'In progress', 'Awaiting decision']) {
      expect(await within(columnOf(word)).findAllByRole('article')).not.toHaveLength(0);
    }
    const callsBefore = vi.mocked(api.worklist).mock.calls.length;

    failReady = false;
    fireEvent.click(within(columnOf('Ready')).getByRole('button', { name: 'Try again' }));

    expect(await within(columnOf('Ready')).findAllByRole('article')).not.toHaveLength(0);
    const retried = vi.mocked(api.worklist).mock.calls.slice(callsBefore);
    expect(retried.map(([query]) => query.state)).toEqual(['ready']);
  });

  it('QA-T09 TC9 warns of requests with no standard only when there are some', async () => {
    const sample = await sampleRowIn('ready');
    const noStandard = ['a', 'b', 'c'].map((suffix, index): WorklistRow => ({
      ...sample,
      requestId: `${sample.requestId.slice(0, -4)}700${String(index)}`,
      number: `QR-NS-${suffix}`,
      state: 'needs_standard',
      standard: null,
    }));
    const { unmount } = renderWorklist(new MemoryQualityReadApi([sample, ...noStandard]));
    expect(await screen.findByText('3 requests have no standard yet.')).toBeInTheDocument();
    unmount();

    renderWorklist(new MemoryQualityReadApi([sample]));
    await boardLoaded();
    expect(screen.queryByText(/have no standard yet/)).not.toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)('QA-T09 TC10 has no axe violations in %s', async (scheme) => {
    const { container } = renderWorklist(new MemoryQualityReadApi(), vi.fn(), scheme);
    await boardLoaded();
    expect(screen.getAllByRole('region')).toHaveLength(boardColumns.length);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
