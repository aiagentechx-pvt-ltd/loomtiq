import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ColDef } from 'ag-grid-community';
import { DataGrid } from '../grid/data-grid';

interface LoadRow {
  id: string;
  rolls: number;
  metres: number;
  note: string;
}

const columns: ColDef<LoadRow>[] = [
  { field: 'rolls', headerName: 'Rolls', width: 100 },
  { field: 'metres', headerName: 'Metres', width: 120 },
  { field: 'note', headerName: 'Note', width: 200 },
  { colId: 'actions', headerName: '', pinned: 'right', width: 96, valueGetter: () => '⋯' },
];

const rows: LoadRow[] = [
  { id: 'truck-1', rolls: 40, metres: 1200, note: 'Loaded' },
  { id: 'truck-2', rolls: 80, metres: 2528, note: 'Waiting' },
];

const totalsRow: LoadRow = {
  id: 'total',
  rolls: 120,
  metres: 3728,
  note: '2 trucks',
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
  args: { highlightRowId: 'truck-2' },
};

export const TotalsRow: Story = {
  args: { totals: totalsRow },
};

export const TotalsAndHighlight: Story = {
  args: { totals: totalsRow, highlightRowId: 'truck-1' },
};
