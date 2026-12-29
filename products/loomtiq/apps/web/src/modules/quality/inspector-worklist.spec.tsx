import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  inspectionMoveErrors,
  moveToInspectionSchema,
  qualityDecisionErrors,
  type InspectionPlace,
  type WorklistRow,
  type WorklistSummary,
} from '@loomtiq/contracts';
import {
  InspectorWorklist,
  inspectionPlacesSample,
  MemoryQualityReadApi,
  memoryLead,
  memoryViewer,
  type QualityReadApi,
} from '@loomtiq/quality/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

const fullPage = 100;
const columnPageSize = 20;
const readyRequestCount = 25;

const boardColumns = [
  { state: 'requested', word: 'Material requested' },
  { state: 'ready', word: 'Ready to inspect' },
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

const holdPlace: InspectionPlace = {
  locationId: '0199b2a0-7c31-7abc-8def-060000000009',
  code: 'QUA-01',
  name: 'Quality hold',
};

const moveOptions = inspectionPlacesSample.map((place) => ({
  value: place.locationId,
  label: `${place.code} ${place.name}`,
}));

function renderMovable(api: QualityReadApi, canMove = true) {
  return render(
    <UiKitProvider timeZone="UTC">
      <InspectorWorklist
        api={api}
        onOpenRequest={vi.fn()}
        canMove={canMove}
        inspectionPlaces={moveOptions}
      />
    </UiKitProvider>,
  );
}

/** The worklist for someone who may both move lots and decide them. */
function renderDeciding(
  api: QualityReadApi,
  onOpenRequest = vi.fn(),
  colorScheme: UiKitProviderProps['colorScheme'] = 'light',
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <InspectorWorklist
        api={api}
        onOpenRequest={onOpenRequest}
        canMove
        canDecide
        inspectionPlaces={moveOptions}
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

/** A sample row in `state`, held at the quality place, with its own number. */
async function heldRow(state: WorklistRow['state'], number: string): Promise<WorklistRow> {
  const sample = await sampleRowIn(state);
  return { ...sample, number, version: 1, place: holdPlace };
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
    .getAllByRole('heading', { level: 3 })
    .reduce((sum, heading) => sum + Number(heading.textContent?.match(/\d+$/)?.[0] ?? 0), 0);
}

/** Picks a kind in the filter row's select. */
async function chooseKind(label: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Inspection kind' }));
  fireEvent.click(await screen.findByTitle(label));
}

function headingOf(word: string): HTMLElement {
  return screen.getByRole('heading', { level: 3, name: new RegExp(`^${word}( \\d+)?$`) });
}

async function boardLoaded() {
  await waitFor(() => {
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });
}

function tileOf(label: string): HTMLElement {
  const [tile] = screen.getAllByText(label, { selector: 'span' });
  if (!tile?.parentElement) {
    throw new Error(`The board has no ${label} tile.`);
  }
  return tile.parentElement;
}

/** A memory board whose summary is fixed, or fails. */
class SummaryApi extends MemoryQualityReadApi {
  constructor(
    private readonly figures: WorklistSummary | 'fail',
    rows?: readonly WorklistRow[],
  ) {
    super(rows);
  }

  override worklistSummary(): Promise<WorklistSummary> {
    if (this.figures === 'fail') {
      return Promise.reject(new Error('The figures failed.'));
    }
    return Promise.resolve(this.figures);
  }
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
  it('INS-U5 TC1 draws one title, the subtitle and the crumbs above four column headings', async () => {
    renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();

    expect(
      screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent),
    ).toEqual(['Inspection worklist']);
    expect(
      screen.getByText('Every inspection request in one queue, by where it is.'),
    ).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: /breadcrumb/i });
    expect(crumbs).toHaveTextContent('Inspection');
    expect(crumbs).toHaveTextContent('Worklist');
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(boardColumns.length);
  });

  it('INS-U5 TC2 starts on Team, reads My work with mine, and Team brings the full board back', async () => {
    const api = new MemoryQualityReadApi();
    const read = vi.spyOn(api, 'worklist');
    renderWorklist(api);
    await boardLoaded();
    const team = screen.getByRole('radio', { name: 'Team' });
    expect(team).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'My work' }));
    await boardLoaded();

    expect(screen.getAllByRole('region')).toHaveLength(boardColumns.length);
    expect(read.mock.calls.some(([query]) => query.mine === true)).toBe(true);

    fireEvent.click(screen.getByRole('radio', { name: 'Team' }));
    await waitFor(() => {
      expect(screen.getAllByRole('region')).toHaveLength(boardColumns.length);
    });
  });

  it('INS-U5 TC3 turns Request material to inspection off and says why', async () => {
    renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();

    const request = screen.getByRole('button', { name: 'Request material to inspection' });
    expect(request).toBeDisabled();
    const reason = screen.getByText(
      'Asking the store for material is not built yet. Use Move to inspection on a card.',
    );
    expect(request).toHaveAttribute('aria-describedby', reason.id);
  });

  it('INS-U5 TC4 shows the Awaiting decision count as its column count, a dash before the counts, and follows search', async () => {
    const rows = await sampleRows();
    const awaiting = rows.filter((row) => row.state === 'awaiting_decision');
    const searched = awaiting.filter((row) => row.item.code === awaiting[0]?.item.code);
    renderWorklist(new MemoryQualityReadApi());
    expect(tileOf('Awaiting decision')).toHaveTextContent('—');
    await boardLoaded();

    expect(tileOf('Awaiting decision')).toHaveTextContent(String(awaiting.length));
    expect(headingOf('Awaiting decision')).toHaveTextContent(String(awaiting.length));

    fireEvent.change(screen.getByLabelText('Search item, lot code'), {
      target: { value: awaiting[0]?.item.code ?? '' },
    });
    await waitFor(() => {
      expect(tileOf('Awaiting decision')).toHaveTextContent(String(searched.length));
    });
    expect(searched.length).toBeLessThan(awaiting.length);
    expect(headingOf('Awaiting decision')).toHaveTextContent(String(searched.length));
  });

  it('INS-U5 TC5 reads the worklist exactly four times per load, one per column', async () => {
    const api = new MemoryQualityReadApi();
    const read = vi.spyOn(api, 'worklist');
    renderWorklist(api);
    await boardLoaded();

    expect(read).toHaveBeenCalledTimes(boardColumns.length);
    expect(read.mock.calls.map(([query]) => query.state)).toEqual(
      boardColumns.map((column) => column.state),
    );
  });

  it('INS-U5 TC6 shows Due today, Overdue and Median turnaround from the summary', async () => {
    const api = new MemoryQualityReadApi();
    const summary = await api.worklistSummary();
    renderWorklist(api);
    await boardLoaded();

    await waitFor(() => {
      expect(tileOf('Due today')).toHaveTextContent(String(summary.dueToday));
    });
    expect(tileOf('Overdue')).toHaveTextContent(String(summary.overdue));
    expect(tileOf('Median turnaround')).toHaveTextContent('21 h 0 min');
  });

  it('INS-U5 TC7 shows a dash while the Awaiting decision count is unknown, and 0 when none awaits a decision', async () => {
    renderWorklist(new MemoryQualityReadApi([await sampleRowIn('ready')]));

    expect(tileOf('Awaiting decision')).toHaveTextContent(/^Awaiting decision—$/);
    await boardLoaded();
    await waitFor(() => {
      expect(tileOf('Awaiting decision')).toHaveTextContent(/^Awaiting decision0$/);
    });
  });

  it('#1826 TC1 shows the figures and names the oldest late request', async () => {
    const late = await sampleRowIn('ready');
    const summary: WorklistSummary = {
      dueToday: 11,
      overdue: 3,
      oldestOverdue: { requestId: late.requestId, number: late.number, dueDate: '2026-12-23' },
      awaitingDecision: 4,
      turnaround: { medianMinutes: 95, windowDays: 30 },
    };
    renderWorklist(new SummaryApi(summary));
    await boardLoaded();

    await waitFor(() => {
      expect(tileOf('Due today')).toHaveTextContent('11');
    });
    expect(tileOf('Overdue')).toHaveTextContent('3');
    expect(tileOf('Overdue')).toHaveTextContent(`Oldest ${late.number}`);
    expect(tileOf('Awaiting decision')).toHaveTextContent(
      String((await sampleRows()).filter((row) => row.state === 'awaiting_decision').length),
    );
    expect(tileOf('Median turnaround')).toHaveTextContent('1 h 35 min');
  });

  it('#1826 TC2 says why a figure is missing', async () => {
    const summary: WorklistSummary = {
      dueToday: 0,
      overdue: 0,
      oldestOverdue: null,
      awaitingDecision: 0,
      turnaround: { medianMinutes: null, windowDays: 30 },
    };
    renderWorklist(new SummaryApi(summary));
    await boardLoaded();

    await waitFor(() => {
      expect(tileOf('Median turnaround')).toHaveTextContent(
        'Nothing was decided in the last 30 days',
      );
    });
    expect(tileOf('Median turnaround')).toHaveTextContent('—');
  });

  it('#1826 TC3 keeps the board when the tiles fail', async () => {
    const ready = await sampleRowIn('ready');
    renderWorklist(new SummaryApi('fail', [ready]));
    await boardLoaded();

    expect(screen.getByRole('button', { name: ready.number })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText('The figures could not be loaded.')).toHaveLength(3);
    });
    expect(tileOf('Due today')).toHaveTextContent('—');
  });

  it('INS-U5 TC8 says there is nothing yet under the frame and tiles when no request exists', async () => {
    renderWorklist(new MemoryQualityReadApi([]));

    expect(await screen.findByText('No inspection requests match.')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Inspection worklist' }),
    ).toBeInTheDocument();
    expect(screen.queryAllByRole('region')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it.each(['light', 'dark'] as const)(
    'INS-U5 TC9 has no axe violations with the frame, header and tiles in %s',
    async (scheme) => {
      const { container } = renderWorklist(new MemoryQualityReadApi(), vi.fn(), scheme);
      await boardLoaded();
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );

  it('QA-T09 TC1 INS-U3 TC1 shows four columns in order, each with its count and no heading of its own', async () => {
    const rows = await sampleRows();
    renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();

    const headings = screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent);
    expect(headings).toHaveLength(boardColumns.length);
    boardColumns.forEach(({ state, word }, index) => {
      const count = rows.filter((row) => row.state === state).length;
      expect(count).toBeGreaterThan(0);
      expect(headings[index]).toBe(`${word} ${String(count)}`);
    });
  });

  it('QA-T09 TC2 INS-U3 TC2 puts each request in its own state column, with what the inspector needs and without what is missing', async () => {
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

    const ready = within(columnOf('Ready to inspect'));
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
    expect(card).toHaveTextContent('Ad hoc · LOT-9 12.5 kg');
    expect(card).toHaveTextContent(`${full.item.code} ${full.item.name}`);
    expect(card).toHaveTextContent(full.supplier?.name ?? 'no supplier');
    expect(card).toHaveTextContent('Due 3 Dec 2026');

    const bareCard = ready.getByRole('button', { name: 'QR-BARE' }).closest('article');
    expect(bareCard).not.toHaveTextContent('Due');
    expect(bareCard).not.toHaveTextContent('—');
  });

  it('QA-T09 TC3 INS-U3 TC3 shows the inspector on an In progress card', async () => {
    const started = await sampleRowIn('in_progress');
    renderWorklist(new MemoryQualityReadApi([started]));
    await boardLoaded();

    const card = within(columnOf('In progress')).getByRole('button', { name: started.number });
    expect(card.closest('article')).toHaveTextContent(started.inspector?.name ?? 'no inspector');
  });

  it('INS-U3 TC4 says progress is not recorded only on the In progress cards', async () => {
    const started = await sampleRowIn('in_progress');
    const ready = await sampleRowIn('ready');
    renderWorklist(new MemoryQualityReadApi([started, ready]));
    await boardLoaded();

    const progressNote = 'Progress is not recorded yet';
    expect(cardOf(started.number)).toHaveTextContent(progressNote);
    expect(cardOf(ready.number)).not.toHaveTextContent(progressNote);
    expect(screen.getAllByText(progressNote)).toHaveLength(1);
  });

  it('QA-T09 TC4 INS-U3 TC6 loads the next page of one column only', async () => {
    const api = new MemoryQualityReadApi([
      ...(await manyReady(readyRequestCount)),
      await sampleRowIn('requested'),
    ]);
    renderWorklist(api);
    await boardLoaded();
    const requestedBefore = within(columnOf('Material requested')).getAllByRole('article');

    const ready = within(columnOf('Ready to inspect'));
    expect(ready.getAllByRole('article')).toHaveLength(columnPageSize);
    fireEvent.click(ready.getByRole('button', { name: 'Load more' }));

    await waitFor(() => {
      expect(ready.getAllByRole('article')).toHaveLength(readyRequestCount);
    });
    expect(ready.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(within(columnOf('Material requested')).getAllByRole('article')).toEqual(requestedBefore);
  });

  it('QA-T09 TC5 INS-U2 TC3 narrows every column by search and kind, and the counts follow', async () => {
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
    await chooseKind('Retest');
    const retests = boardRows.filter((row) => row.kind === 'retest');
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(retests.length);
    });
    expect(retests.length).toBeLessThan(boardRows.length);
    expect(headingCounts()).toBe(retests.length);

    await chooseKind('All kinds');
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(boardRows.length);
    });
    expect(screen.queryByLabelText(/^Due by/)).toBeNull();
  });

  it('INS-U2 TC2 #1017 TC1 offers All kinds, Incoming, Retest and Ad hoc in a select, not as chips', async () => {
    renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();
    expect(screen.getByText('All kinds')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Inspection kind' }));

    for (const label of ['All kinds', 'Incoming', 'Retest', 'Ad hoc']) {
      expect(await screen.findByTitle(label)).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: label })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('tab', { name: 'All' })).not.toBeInTheDocument();
  });

  it('QA-T09 TC6 INS-U2 TC4 says nothing matches and Clear filters restores the board', async () => {
    renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();
    const countBeforeFilters = headingCounts();

    await chooseKind('Retest');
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
    await waitFor(() => {
      expect(headingCounts()).toBe(countBeforeFilters);
    });
  });

  it('QA-T09 TC7 INS-U3 TC6 opens a request from its number, once', async () => {
    const ready = await sampleRowIn('ready');
    const { onOpenRequest } = renderWorklist(new MemoryQualityReadApi());
    await boardLoaded();

    fireEvent.click(
      within(columnOf('Ready to inspect')).getByRole('button', { name: ready.number }),
    );

    expect(onOpenRequest).toHaveBeenCalledTimes(1);
    expect(onOpenRequest).toHaveBeenCalledWith(ready);
  });

  it('QA-T09 TC8 INS-U3 TC6 fails one column with Retry and leaves the other three', async () => {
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
      await within(columnOf('Ready to inspect')).findByText(
        'Inspection requests could not be loaded.',
      ),
    ).toBeInTheDocument();
    for (const word of ['Material requested', 'In progress', 'Awaiting decision']) {
      expect(await within(columnOf(word)).findAllByRole('article')).not.toHaveLength(0);
    }
    const callsBefore = vi.mocked(api.worklist).mock.calls.length;

    failReady = false;
    fireEvent.click(
      within(columnOf('Ready to inspect')).getByRole('button', { name: 'Try again' }),
    );

    expect(await within(columnOf('Ready to inspect')).findAllByRole('article')).not.toHaveLength(0);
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

  it.each(['light', 'dark'] as const)(
    'QA-T09 TC10 INS-U2 TC6 INS-U3 TC8 has no axe violations in %s',
    async (scheme) => {
      const { container } = renderWorklist(new MemoryQualityReadApi(), vi.fn(), scheme);
      await boardLoaded();
      expect(screen.getAllByRole('region')).toHaveLength(boardColumns.length);
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );

  it('INS-T06 TC1 INS-U3 TC7 shows where the lot is on the card, and no place line without a place', async () => {
    const placed = { ...(await heldRow('ready', 'QR-PLACED')), place: inspectionPlacesSample[0] };
    const nullPlace: WorklistRow = { ...placed, number: 'QR-NULL', place: null };
    const absentPlace: WorklistRow = { ...placed, number: 'QR-ABSENT' };
    delete absentPlace.place;
    renderWorklist(new MemoryQualityReadApi([placed, nullPlace, absentPlace]));
    await boardLoaded();

    expect(cardOf('QR-PLACED')).toHaveTextContent('At INS-01 Inspection area');
    expect(cardOf('QR-NULL')).not.toHaveTextContent('At ');
    expect(cardOf('QR-ABSENT')).not.toHaveTextContent('At ');
  });

  it('INS-T06 TC2 INS-U3 TC7 offers the move on requested and ready cards that have a place, for a user with the right', async () => {
    const rows = [
      await heldRow('requested', 'QR-REQUESTED'),
      await heldRow('ready', 'QR-READY'),
      await heldRow('awaiting_decision', 'QR-AWAITING'),
      { ...(await heldRow('ready', 'QR-NOPLACE')), place: null },
    ];
    const { unmount } = renderMovable(new MemoryQualityReadApi(rows));
    await boardLoaded();

    const move = 'Move to inspection';
    expect(within(cardOf('QR-REQUESTED')).getByRole('button', { name: move })).toBeInTheDocument();
    expect(within(cardOf('QR-READY')).getByRole('button', { name: move })).toBeInTheDocument();
    expect(within(cardOf('QR-AWAITING')).queryByRole('button', { name: move })).toBeNull();
    expect(within(cardOf('QR-NOPLACE')).queryByRole('button', { name: move })).toBeNull();
    unmount();

    renderMovable(new MemoryQualityReadApi(rows), false);
    await boardLoaded();
    expect(screen.queryByRole('button', { name: move })).toBeNull();
  });

  it.each(['requested', 'ready'] as const)(
    'QUA-U5 TC2 a %s card of a request made of units offers no Move to inspection',
    async (state) => {
      const rows = [
        { ...(await heldRow(state, 'QR-UNITS')), unitCount: 3 },
        { ...(await heldRow(state, 'QR-LOT')), requestId: crypto.randomUUID() },
      ];
      renderMovable(new MemoryQualityReadApi(rows));
      await boardLoaded();

      const move = 'Move to inspection';
      expect(within(cardOf('QR-UNITS')).queryByRole('button', { name: move })).toBeNull();
      expect(within(cardOf('QR-LOT')).getByRole('button', { name: move })).toBeInTheDocument();
    },
  );

  it('QUA-U5 TC4 shows the unit count of a unit request and has no axe violations', async () => {
    const unitRow = (await sampleRows()).find((row) => row.unitCount !== undefined);
    if (!unitRow) {
      throw new Error('The sample has no unit request.');
    }
    const { container } = renderWorklist(new MemoryQualityReadApi([unitRow]));
    await boardLoaded();

    expect(cardOf(unitRow.number)).toHaveTextContent(
      `Handling units: ${String(unitRow.unitCount)}`,
    );
    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('INS-U4 TC2 opens the request once from the primary Decide on an awaiting-decision card', async () => {
    const awaiting = await heldRow('awaiting_decision', 'QR-AWAITING');
    const onOpen = vi.fn();
    renderDeciding(new MemoryQualityReadApi([awaiting]), onOpen);
    await boardLoaded();

    const decide = within(cardOf('QR-AWAITING')).getByRole('button', { name: 'Decide' });
    fireEvent.click(decide);

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith(awaiting);
  });

  it('INS-U4 TC3 offers no Decide without the right to decide', async () => {
    const rows = [
      await heldRow('ready', 'QR-READY'),
      await heldRow('awaiting_decision', 'QR-AWAITING'),
    ];
    renderMovable(new MemoryQualityReadApi(rows));
    await boardLoaded();

    expect(screen.queryByRole('button', { name: 'Decide' })).toBeNull();
  });

  it('#956 TC1 shows a ready card no Start without the right to inspect, and never Decide', async () => {
    renderDeciding(new MemoryQualityReadApi([await heldRow('ready', 'QR-READY')]));
    await boardLoaded();

    const card = within(cardOf('QR-READY'));
    expect(card.queryByRole('button', { name: 'Start' })).toBeNull();
    expect(card.queryByText('Result capture is not built yet')).toBeNull();
    expect(card.queryByRole('button', { name: 'Decide' })).toBeNull();
  });

  it('INS-U4 TC5 offers a requested card only Move and an in-progress card nothing', async () => {
    const rows = [
      await heldRow('requested', 'QR-REQUESTED'),
      await heldRow('in_progress', 'QR-PROGRESS'),
    ];
    renderDeciding(new MemoryQualityReadApi(rows));
    await boardLoaded();

    expect(
      within(cardOf('QR-REQUESTED'))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['QR-REQUESTED', 'Move to inspection']);
    expect(within(cardOf('QR-PROGRESS')).getAllByRole('button')).toHaveLength(1);
  });

  it.each(['light', 'dark'] as const)(
    'INS-U4 TC7 has no axe violations with Start, Move and Decide on the cards in %s',
    async (scheme) => {
      const rows = [
        await heldRow('ready', 'QR-READY'),
        await heldRow('awaiting_decision', 'QR-AWAITING'),
      ];
      const { container } = renderDeciding(new MemoryQualityReadApi(rows), vi.fn(), scheme);
      await boardLoaded();
      expect(within(cardOf('QR-AWAITING')).getByRole('button', { name: 'Decide' })).toBeEnabled();
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );

  it('INS-T06 TC3 INS-U3 TC7 moves the lot to the picked place, closes the dialog and shows the new place after a reload', async () => {
    const requested = await heldRow('requested', 'QR-MOVING');
    const api = new MemoryQualityReadApi([requested]);
    const move = vi.spyOn(api, 'moveToInspection');
    renderMovable(api);
    await boardLoaded();

    fireEvent.click(
      within(cardOf('QR-MOVING')).getByRole('button', { name: 'Move to inspection' }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByLabelText('Inspection place'));
    fireEvent.click(await screen.findByTitle('INS-01 Inspection area'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    const body = move.mock.calls[0]?.[0];
    expect(moveToInspectionSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({
      requestId: requested.requestId,
      expectedRequestVersion: 1,
      toLocationId: inspectionPlacesSample[0]?.locationId,
    });
    await waitFor(() => {
      expect(
        within(columnOf('Ready to inspect')).getByRole('button', { name: 'QR-MOVING' }),
      ).toBeInTheDocument();
    });
    expect(cardOf('QR-MOVING')).toHaveTextContent('At INS-01 Inspection area');
  });

  it('#967 TC4 a move whose answer is lost locks the place, and the next press sends the same move', async () => {
    const api = new MemoryQualityReadApi([await heldRow('ready', 'QR-LOST')]);
    const move = vi.spyOn(api, 'moveToInspection');
    move.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderMovable(api);
    await boardLoaded();
    fireEvent.click(within(cardOf('QR-LOST')).getByRole('button', { name: 'Move to inspection' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByLabelText('Inspection place'));
    fireEvent.click(await screen.findByTitle('INS-01 Inspection area'));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));

    expect(
      await within(dialog).findByText(
        'The result is not known. Press again: sending it again is safe.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Inspection place')).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: /Move$/ }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(move.mock.calls[1]).toEqual(move.mock.calls[0]);
  });

  it('#900 TC1 a refused move names the lot and both quantities, with what each one is', async () => {
    const api = new MemoryQualityReadApi([await heldRow('ready', 'QR-RAISED')]);
    const difference = 'LOT-7: 55 KGM / 50 KGM';
    const { code, message } = qualityDecisionErrors.heldStockNotCovered;
    vi.spyOn(api, 'moveToInspection').mockResolvedValue({
      ok: false,
      failure: {
        code,
        message,
        fields: [{ field: 'requestId', message: `${message} ${difference}` }],
      },
    });
    renderMovable(api);
    await boardLoaded();
    fireEvent.click(
      within(cardOf('QR-RAISED')).getByRole('button', { name: 'Move to inspection' }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByLabelText('Inspection place'));
    fireEvent.click(await screen.findByTitle('INS-01 Inspection area'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));

    expect(
      await within(dialog).findByText(`(on hold / requested): ${difference}`, { exact: false }),
    ).toBeInTheDocument();
  });

  it('INS-T06 TC4 INS-U3 TC7 shows the refusal message in the dialog and reuses the command id on the next confirm', async () => {
    const api = new MemoryQualityReadApi([await heldRow('ready', 'QR-REFUSED')]);
    const move = vi.spyOn(api, 'moveToInspection');
    move.mockResolvedValueOnce({ ok: false, failure: inspectionMoveErrors.notInspectionPlace });
    renderMovable(api);
    await boardLoaded();

    fireEvent.click(
      within(cardOf('QR-REFUSED')).getByRole('button', { name: 'Move to inspection' }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByLabelText('Inspection place'));
    fireEvent.click(await screen.findByTitle('INS-01 Inspection area'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));

    expect(
      await within(dialog).findByText(inspectionMoveErrors.notInspectionPlace.message),
    ).toBeInTheDocument();
    // The button still carries its leaving spinner, so its name is "loading Move".
    fireEvent.click(within(dialog).getByRole('button', { name: /Move$/ }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(move).toHaveBeenCalledTimes(2);
    expect(move.mock.calls[1]?.[0].commandId).toBe(move.mock.calls[0]?.[0].commandId);
  });

  function renderAssignable(api: QualityReadApi) {
    render(
      <UiKitProvider timeZone="UTC">
        <InspectorWorklist api={api} onOpenRequest={vi.fn()} canAssign />
      </UiKitProvider>,
    );
  }

  async function assignIn(dialog: HTMLElement, name: string) {
    fireEvent.mouseDown(within(dialog).getByLabelText('Person'));
    fireEvent.click(await screen.findByTitle(name));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
  }

  it('#1821 TC1 shows who has it after a lead assigns the request', async () => {
    const requested = { ...(await heldRow('requested', 'QR-ASSIGN')), assignee: null };
    const api = new MemoryQualityReadApi([requested]);
    renderAssignable(api);
    await boardLoaded();

    fireEvent.click(within(cardOf('QR-ASSIGN')).getByRole('button', { name: 'Assign' }));
    await assignIn(await screen.findByRole('dialog'), memoryLead.name);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await boardLoaded();
    expect(cardOf('QR-ASSIGN')).toHaveTextContent(`Assigned to ${memoryLead.name}`);
  });

  it('#1821 TC2 needs the permission: a card without it offers no Assign', async () => {
    const requested = await heldRow('requested', 'QR-NO-ASSIGN');
    renderWorklist(new MemoryQualityReadApi([requested]));
    await boardLoaded();

    expect(
      within(cardOf('QR-NO-ASSIGN')).queryByRole('button', { name: 'Assign' }),
    ).not.toBeInTheDocument();
  });

  it('#1821 TC3 uses the assignment for my work: assigned to me or started by me', async () => {
    const assigned = {
      ...(await heldRow('requested', 'QR-MINE-ASSIGNED')),
      assignee: memoryViewer,
      inspector: null,
    };
    const started = {
      ...(await heldRow('in_progress', 'QR-MINE-STARTED')),
      assignee: null,
      inspector: memoryViewer,
    };
    const other = {
      ...(await heldRow('requested', 'QR-OTHER')),
      assignee: memoryLead,
      inspector: null,
    };
    renderWorklist(new MemoryQualityReadApi([assigned, started, other]));
    await boardLoaded();

    fireEvent.click(screen.getByRole('radio', { name: 'My work' }));
    await boardLoaded();

    expect(screen.getByRole('button', { name: 'QR-MINE-ASSIGNED' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'QR-MINE-STARTED' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'QR-OTHER' })).not.toBeInTheDocument();
  });

  it('#1821 TC4 recovers from a conflict: the request is read again and the next Assign succeeds', async () => {
    const stale = { ...(await heldRow('requested', 'QR-CONFLICT')), assignee: null };
    const api = new MemoryQualityReadApi([stale]);
    renderAssignable(api);
    await boardLoaded();
    fireEvent.click(within(cardOf('QR-CONFLICT')).getByRole('button', { name: 'Assign' }));
    const dialog = await screen.findByRole('dialog');
    await api.assign({
      commandId: newCommandId(),
      requestId: stale.requestId,
      expectedVersion: stale.version,
      assigneeId: memoryViewer.id,
    });

    await assignIn(dialog, memoryLead.name);
    expect(
      await within(dialog).findByText(/^This request changed, so it was not assigned/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(cardOf('QR-CONFLICT')).toHaveTextContent(`Assigned to ${memoryViewer.name}`);
    });

    // The button still carries its leaving spinner, so its name is "loading Assign".
    fireEvent.click(within(dialog).getByRole('button', { name: /Assign$/ }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await boardLoaded();
    expect(cardOf('QR-CONFLICT')).toHaveTextContent(`Assigned to ${memoryLead.name}`);
  });

  it('#1821 TC3 keeps the counts of My work when a read of Team ends after the switch', async () => {
    const api = new MemoryQualityReadApi([
      { ...(await heldRow('requested', 'QR-OTHER')), assignee: memoryLead, inspector: null },
    ]);
    const answer = api.worklist.bind(api);
    let endTeamReads = () => {};
    const teamReads = new Promise<void>((resolve) => {
      endTeamReads = resolve;
    });
    vi.spyOn(api, 'worklist').mockImplementation(async (query) => {
      if (query.mine !== true) {
        await teamReads;
      }
      return answer(query);
    });
    renderWorklist(api);
    fireEvent.click(screen.getByRole('radio', { name: 'My work' }));
    const nothingMine = 'Nothing is assigned to you, and you have started no inspection.';
    expect(await screen.findByText(nothingMine)).toBeInTheDocument();

    await act(async () => {
      endTeamReads();
      await teamReads;
    });
    expect(screen.getByText(nothingMine)).toBeInTheDocument();
  });
});
