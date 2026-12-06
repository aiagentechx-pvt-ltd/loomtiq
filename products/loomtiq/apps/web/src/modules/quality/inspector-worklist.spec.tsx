import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorklistRow } from '@loomtiq/contracts';
import { InspectorWorklist, MemoryQualityReadApi, type QualityReadApi } from '@loomtiq/quality/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

const firstPageSize = 50;
const sampleRequestCount = 55;
const fullPage = 100;

const stateWords = {
  needs_standard: 'No standard',
  requested: 'Material requested',
  ready: 'Ready',
  in_progress: 'In progress',
  awaiting_decision: 'Awaiting decision',
  decided: 'Decided',
  cancelled: 'Cancelled',
};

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

async function requestTable() {
  return screen.findByRole('table', { name: 'Inspection requests' });
}

function tableRows(table: HTMLElement): HTMLTableRowElement[] {
  return [...table.querySelectorAll('tbody tr')].filter(
    (row) => row instanceof HTMLTableRowElement,
  );
}

async function sampleRows() {
  const page = await new MemoryQualityReadApi().worklist({ pageSize: fullPage });
  return page.rows;
}

async function firstSampleRow(): Promise<WorklistRow> {
  const [first] = await sampleRows();
  if (!first) {
    throw new Error('The sample has no requests.');
  }
  return first;
}

/** A worklist with exactly this one request. */
function apiOf(row: WorklistRow) {
  return new MemoryQualityReadApi([row]);
}

async function onlyRowOf(api: QualityReadApi): Promise<HTMLTableRowElement> {
  renderWorklist(api);
  const [row] = tableRows(await requestTable());
  if (!row) {
    throw new Error('The table has no row.');
  }
  return row;
}

describe('inspector worklist', () => {
  it('QA-T01 TC2 pages with a cursor and counts each state as the sample has it', async () => {
    const rows = await sampleRows();
    renderWorklist(new MemoryQualityReadApi());
    const table = await requestTable();
    expect(tableRows(table)).toHaveLength(firstPageSize);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() => {
      expect(tableRows(table)).toHaveLength(sampleRequestCount);
    });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    const tabs = within(screen.getByRole('tablist'));
    expect(tabs.getByRole('tab', { name: `All (${rows.length})` })).toBeInTheDocument();
    for (const [state, word] of Object.entries(stateWords)) {
      const count = rows.filter((row) => row.state === state).length;
      expect(count).toBeGreaterThan(0);
      expect(tabs.getByRole('tab', { name: `${word} (${count})` })).toBeInTheDocument();
    }
  });

  it('QA-T01 TC3 shows only ready requests on the Ready tab, and says so when a search finds none', async () => {
    const readyCount = (await sampleRows()).filter((row) => row.state === 'ready').length;
    renderWorklist(new MemoryQualityReadApi());
    await requestTable();

    await userEvent.click(screen.getByRole('tab', { name: /^Ready \(/ }));
    await waitFor(() => {
      expect(tableRows(screen.getByRole('table', { name: 'Inspection requests' }))).toHaveLength(
        readyCount,
      );
    });

    fireEvent.change(screen.getByLabelText('Search item, lot code'), {
      target: { value: 'no such item' },
    });
    expect(await screen.findByText('No inspection requests match.')).toBeInTheDocument();
  });

  it('QA-T01 TC4 shows a request with no standard, an overdue request and the lot quantity as received', async () => {
    const sample = await firstSampleRow();
    const noStandard: WorklistRow = {
      ...sample,
      state: 'needs_standard',
      standard: null,
      lot: { code: 'LOT-9', quantity: { value: '12.500', unit: 'KGM' } },
      isOverdue: true,
      supplier: null,
      inspector: null,
    };
    const row = await onlyRowOf(apiOf(noStandard));
    const cells = [...row.querySelectorAll('td')].map((cell) => cell.textContent ?? '');

    expect(within(row).getByText('No standard')).toBeInTheDocument();
    expect(within(row).getByText('Overdue')).toBeInTheDocument();
    expect(cells[3]).toBe('—');
    expect(cells[4]).toBe('LOT-9 12.500 kg');
    expect(cells[7]).toBe('—');
    expect(cells[8]).toBe('—');
  });

  it('QA-T01 TC5 opens a request from its number, once', async () => {
    const first = await firstSampleRow();
    const { onOpenRequest } = renderWorklist(new MemoryQualityReadApi());
    const table = await requestTable();

    fireEvent.click(within(table).getByRole('button', { name: first.number }));

    expect(onOpenRequest).toHaveBeenCalledTimes(1);
    expect(onOpenRequest).toHaveBeenCalledWith(first);
  });

  it('QA-T01 TC6 shows the error state with Retry when the worklist cannot be loaded', async () => {
    const api = new MemoryQualityReadApi();
    vi.spyOn(api, 'worklist').mockRejectedValueOnce(new Error('The service is down.'));
    renderWorklist(api);

    expect(await screen.findByText('Inspection requests could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await requestTable()).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)('QA-T01 TC7 has no axe violations in %s', async (scheme) => {
    const { container } = renderWorklist(new MemoryQualityReadApi(), vi.fn(), scheme);
    await requestTable();
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
