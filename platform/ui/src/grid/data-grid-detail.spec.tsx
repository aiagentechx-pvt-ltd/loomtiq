import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ColDef } from 'ag-grid-community';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { DataGrid } from './data-grid';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

interface PackRow {
  id: string;
  item: string;
  packages: number;
}

const columnDefs: ColDef<PackRow>[] = [
  { field: 'item', headerName: 'Item', width: 160 },
  { field: 'packages', headerName: 'Packages', width: 100 },
];

const packRows: PackRow[] = [
  { id: 'a', item: 'PK-001', packages: 24 },
  { id: 'b', item: 'PK-025', packages: 24 },
];

function mount(
  rows: PackRow[],
  renderRowDetail: (row: PackRow) => ReactNode = (row) => `Clones of ${row.item}`,
  onSelectedChange?: (selected: PackRow[]) => void,
) {
  const grid = (nextRows: PackRow[]) => (
    <UiKitProvider>
      <div style={{ width: 640, height: 400 }}>
        <DataGrid<PackRow>
          rows={nextRows}
          showSelection={onSelectedChange !== undefined}
          onSelectedChange={onSelectedChange}
          rowLabel={(row) => row.item}
          columnDefs={columnDefs}
          getRowId={(params) => params.data.id}
          renderRowDetail={renderRowDetail}
          domLayout="normal"
          containerStyle={{ height: 400 }}
        />
      </div>
    </UiKitProvider>
  );
  const view = render(grid(rows));
  return { ...view, replaceRows: (nextRows: PackRow[]) => view.rerender(grid(nextRows)) };
}

async function toggles(): Promise<[HTMLElement, HTMLElement]> {
  return waitFor(() => {
    const [first, second, ...others] = screen.getAllByRole('button', { name: /details/i });
    if (!first || !second || others.length > 0) {
      throw new Error('Expected one toggle for each of the two rows');
    }
    return [first, second];
  });
}

function toggleCell(container: HTMLElement, position: number): HTMLElement {
  const cell = container.querySelectorAll<HTMLElement>('.ag-cell[col-id="lq-expand"]')[position];
  if (!cell) {
    throw new Error('No toggle cell at position ' + position);
  }
  return cell;
}

describe('DataGrid expandable rows', () => {
  it('#549 TC5 opens a detail row under its row when the toggle is clicked', async () => {
    mount(packRows);
    const [first] = await toggles();
    expect(first.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(first);
    await waitFor(() => expect(screen.getByText('Clones of PK-001')).toBeTruthy());
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(first.getAttribute('aria-label')).toBe('Details for PK-001');
    const region = await screen.findByRole('region', { name: 'Details for PK-001' });
    expect(first.getAttribute('aria-controls')).toBe(region.id);
  });

  it('#549 TC5 opens and closes a detail row from the keyboard', async () => {
    mount(packRows);
    const [first] = await toggles();
    first.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByText('Clones of PK-001')).toBeTruthy());
    await userEvent.keyboard(' ');
    await waitFor(() => expect(screen.queryByText('Clones of PK-001')).toBeNull());
    expect(first.getAttribute('aria-expanded')).toBe('false');
  });

  it('#549 TC5 keeps focus on the toggle after it opens', async () => {
    mount(packRows);
    const [first] = await toggles();
    await userEvent.click(first);
    await waitFor(() => expect(screen.getByText('Clones of PK-001')).toBeTruthy());
    expect(document.activeElement).toBe(first);
  });

  it('#549 TC5 keeps several rows open at once', async () => {
    mount(packRows);
    const [first, second] = await toggles();
    await userEvent.click(first);
    await userEvent.click(second);
    await waitFor(() => {
      expect(screen.getByText('Clones of PK-001')).toBeTruthy();
      expect(screen.getByText('Clones of PK-025')).toBeTruthy();
    });
  });

  it('#549 TC5 closes a row whose data was replaced and keeps the others open', async () => {
    const { replaceRows } = mount(packRows);
    const [first, second] = await toggles();
    await userEvent.click(first);
    await userEvent.click(second);
    await waitFor(() => expect(screen.getByText('Clones of PK-025')).toBeTruthy());
    replaceRows([{ id: 'a', item: 'PK-001', packages: 30 }, ...packRows.slice(1)]);
    await waitFor(() => expect(screen.queryByText('Clones of PK-001')).toBeNull());
    expect(screen.getByText('Clones of PK-025')).toBeTruthy();
  });

  it('#549 TC5 says so when the detail has nothing to show', async () => {
    mount(packRows, () => null);
    const [first] = await toggles();
    await userEvent.click(first);
    const message = await screen.findByText('Nothing more to show for this row.');
    expect(message.closest('.lq-grid-row-detail')).toBeTruthy();
  });

  it('#549 TC5 opens and closes a row from its focused cell, leaving the selection alone', async () => {
    const selections: PackRow[][] = [];
    const { container } = mount(packRows, undefined, (selected) => selections.push(selected));
    await toggles();
    toggleCell(container, 0).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByText('Clones of PK-001')).toBeTruthy());
    toggleCell(container, 0).focus();
    await userEvent.keyboard(' ');
    await waitFor(() => expect(screen.queryByText('Clones of PK-001')).toBeNull());
    expect(selections).toEqual([]);
  });

  it('#549 TC5 never selects a detail row', async () => {
    const selections: PackRow[][] = [];
    const { container } = mount(packRows, undefined, (selected) => selections.push(selected));
    const [first] = await toggles();
    await userEvent.click(first);
    await screen.findByText('Clones of PK-001');
    const selectAll = container.querySelector<HTMLElement>(
      '.ag-header-select-all input[type="checkbox"]',
    );
    if (!selectAll) {
      throw new Error('No select-all checkbox');
    }
    await userEvent.click(selectAll);
    await waitFor(() => expect(selections.at(-1)?.map((row) => row.id)).toEqual(['a', 'b']));
  });

  it('#549 TC5 uses no AG Grid Enterprise import', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const sources = readdirSync(here).filter(
      (name) => (name.endsWith('.ts') || name.endsWith('.tsx')) && !name.includes('.spec.'),
    );
    const enterprise = sources.filter((name) =>
      readFileSync(join(here, name), 'utf8').includes("from 'ag-grid-enterprise'"),
    );
    expect(enterprise).toEqual([]);
  });
});
