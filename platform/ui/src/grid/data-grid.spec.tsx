import { cleanup, render, waitFor } from '@testing-library/react';
import type { ColDef } from 'ag-grid-community';
import type { ReactNode, CSSProperties } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DataGrid } from './data-grid';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

interface CargoRow {
  id: string;
  packages: number;
  quantity: number;
}

const columnDefs: ColDef<CargoRow>[] = [
  { field: 'packages', headerName: 'Packages', width: 100 },
  { field: 'quantity', headerName: 'Quantity', width: 120 },
];

const bodyRows: CargoRow[] = [
  { id: 'a', packages: 40, quantity: 1200 },
  { id: 'b', packages: 80, quantity: 2528 },
];

const totals: CargoRow = { id: 'totals', packages: 120, quantity: 3728 };

function GridFrame({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div data-testid="grid-host" style={style}>
      {children}
    </div>
  );
}

function mount(
  extra: { totalsRow?: CargoRow; highlightRowId?: string; showSelection?: boolean } = {},
) {
  const { container } = render(
    <UiKitProvider>
      <GridFrame style={{ width: 640, height: 280 }}>
        <DataGrid<CargoRow>
          rows={bodyRows}
          showSelection={extra.showSelection ?? false}
          columnDefs={columnDefs}
          getRowId={(params) => params.data.id}
          totalsRow={extra.totalsRow}
          highlightRowId={extra.highlightRowId}
          domLayout="normal"
          containerStyle={{ height: 280 }}
        />
      </GridFrame>
    </UiKitProvider>,
  );
  return container;
}

// The first grid mount loads the grid engine and is slow. Pay for it here, under the hook's timeout,
// so no test's own timeout carries it.
beforeAll(() => {
  mount();
  cleanup();
});

describe('DataGrid totals and highlight', () => {
  it('#549 TC2 pins a totals row on the inset fill', async () => {
    const container = mount({ totalsRow: totals });
    // The pinned container appears before its row is drawn, so wait for the row itself.
    await waitFor(() => {
      expect(
        container.querySelector('.ag-grid-pinned-bottom-rows .lq-grid-row-totals'),
      ).toBeTruthy();
    });
    const pinned = container.querySelector('.ag-grid-pinned-bottom-rows .lq-grid-row-totals');
    expect(pinned).toBeTruthy();
    expect(pinned?.textContent).toContain('120');
    expect(pinned?.textContent).toContain('3728');
  });

  it('#549 TC2 hides the selection checkbox on a pinned totals row', async () => {
    const container = mount({ totalsRow: totals, showSelection: true });
    await waitFor(() => {
      expect(
        container.querySelector('.ag-grid-pinned-bottom-rows .lq-grid-row-totals'),
      ).toBeTruthy();
    });
    const pinned = container.querySelector('.ag-grid-pinned-bottom-rows');
    expect(pinned?.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('#549 TC2 highlights a row without selecting it', async () => {
    const container = mount({ highlightRowId: 'b' });
    await waitFor(() => {
      expect(container.querySelector('.lq-grid-row-highlight')).toBeTruthy();
    });
    const highlighted = container.querySelectorAll('.lq-grid-row-highlight');
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0]?.getAttribute('row-id')).toBe('b');
    expect(highlighted[0]?.getAttribute('aria-selected')).not.toBe('true');
  });
});
