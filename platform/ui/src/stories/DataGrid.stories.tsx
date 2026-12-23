import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ColDef } from 'ag-grid-community';
import { useEffect, useRef, type ReactNode } from 'react';
import { DataGrid } from '../grid/data-grid';
import { HiddenHeader } from '../grid/hidden-header';
import { translate } from '../i18n/translate';

interface LoadRow {
  id: string;
  packages: number;
  quantity: number;
  note: string;
}

const columns: ColDef<LoadRow>[] = [
  { field: 'packages', headerName: 'Packages', width: 100 },
  { field: 'quantity', headerName: 'Quantity', width: 120 },
  { field: 'note', headerName: 'Note', width: 200 },
  {
    colId: 'actions',
    headerName: translate('list.rowMenu'),
    headerComponent: HiddenHeader,
    pinned: 'right',
    width: 96,
    valueGetter: () => '⋯',
  },
];

const rows: LoadRow[] = [
  { id: 'load-1', packages: 40, quantity: 1200, note: 'Loaded' },
  { id: 'load-2', packages: 80, quantity: 2528, note: 'Waiting' },
];

const totalsRow: LoadRow = {
  id: 'total',
  packages: 120,
  quantity: 3728,
  note: '2 loads',
};

function GridStory({ highlightRowId, totals }: { highlightRowId?: string; totals?: LoadRow }) {
  return (
    <div style={{ width: 720, height: 320 }}>
      <DataGrid<LoadRow>
        rows={rows}
        showSelection={false}
        columnDefs={columns}
        getRowId={(params) => params.data.id}
        highlightRowId={highlightRowId}
        totalsRow={totals}
      />
    </div>
  );
}

const meta = { title: 'DataGrid', component: GridStory } satisfies Meta<typeof GridStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {},
};

export const HighlightedRow: Story = {
  args: { highlightRowId: 'load-2' },
};

export const TotalsRow: Story = {
  args: { totals: totalsRow },
};

export const TotalsAndHighlight: Story = {
  args: { totals: totalsRow, highlightRowId: 'load-1' },
};

/** The header states: a sortable column, a selection checkbox column, and a grid to focus and hover. */
function SortableSelectableStory() {
  return (
    <div style={{ width: 720, height: 320 }}>
      <DataGrid<LoadRow>
        rows={rows}
        showSelection
        columnDefs={columns.map((column) => ({ ...column, sortable: true }))}
        getRowId={(params) => params.data.id}
      />
    </div>
  );
}

export const SortableHeaderWithSelection: StoryObj<typeof SortableSelectableStory> = {
  render: () => <SortableSelectableStory />,
};

/** Opens the rows at these positions once the grid has drawn their toggles. */
function ExpandableStory({
  openRows,
  detail,
}: {
  openRows: number[];
  detail: (row: LoadRow) => ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const toggles =
        host.current?.querySelectorAll<HTMLButtonElement>('.lq-grid-row-toggle') ?? [];
      if (toggles.length === 0) {
        return;
      }
      window.clearInterval(timer);
      openRows.forEach((position) => toggles[position]?.click());
    }, 100);
    return () => window.clearInterval(timer);
  }, [openRows]);
  return (
    <div ref={host} style={{ width: 720, height: 400 }}>
      <DataGrid<LoadRow>
        rows={rows}
        showSelection={false}
        columnDefs={columns}
        getRowId={(params) => params.data.id}
        renderRowDetail={detail}
        rowLabel={(row) => row.id}
      />
    </div>
  );
}

const loadDetail = (row: LoadRow) => `${row.packages} packages on ${row.id}`;

export const ExpandableCollapsed: StoryObj<typeof ExpandableStory> = {
  render: () => <ExpandableStory openRows={[]} detail={loadDetail} />,
};

export const ExpandableOneOpen: StoryObj<typeof ExpandableStory> = {
  render: () => <ExpandableStory openRows={[0]} detail={loadDetail} />,
};

export const ExpandableManyOpen: StoryObj<typeof ExpandableStory> = {
  render: () => <ExpandableStory openRows={[0, 1]} detail={loadDetail} />,
};

export const ExpandableEmptyDetail: StoryObj<typeof ExpandableStory> = {
  render: () => <ExpandableStory openRows={[0]} detail={() => null} />,
};
