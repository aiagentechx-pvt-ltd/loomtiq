import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';
import { LineItems, type LineItemsColumn } from '../form/line-items';

type StoryRow = {
  id: string;
  sourceCode: string;
  unit: string;
  factor: string;
  selected: boolean;
};

const mappingColumns: readonly LineItemsColumn[] = [
  { key: 'sourceCode', label: 'Source code', kind: 'text', width: 140 },
  {
    key: 'unit',
    label: 'Unit',
    kind: 'select',
    width: 120,
    options: [
      { value: 'MTR', label: 'MTR' },
      { value: 'KG', label: 'KG' },
      { value: 'PACK', label: 'PACK' },
    ],
  },
  { key: 'factor', label: 'Factor', kind: 'quantity', width: 100 },
  { key: 'selected', label: 'Map', kind: 'checkbox', width: 72 },
];

const seedRows: StoryRow[] = [
  { id: '1', sourceCode: 'PACK(2000MTR)', unit: 'PACK', factor: '2000', selected: true },
  { id: '2', sourceCode: 'GROSS', unit: 'KG', factor: '144', selected: false },
];

function LineItemsDemo({
  rows: initial,
  errors,
}: {
  rows: StoryRow[];
  errors?: Record<string, string>;
}) {
  const [rows, setRows] = useState(initial);
  const nextId = useRef(initial.length + 1);
  return (
    <LineItems
      columns={mappingColumns}
      rows={rows}
      onChange={setRows}
      errors={errors}
      addLabelKey="form.lineItems.addRow"
      rowKey={(row) => row.id}
      createRow={() => {
        const id = String(nextId.current);
        nextId.current += 1;
        return {
          id,
          sourceCode: '',
          unit: 'MTR',
          factor: '',
          selected: false,
        };
      }}
    />
  );
}

const meta = { title: 'LineItems', component: LineItemsDemo } satisfies Meta<typeof LineItemsDemo>;
export default meta;
type Story = StoryObj<typeof meta>;

export const MappingTable: Story = {
  args: { rows: seedRows },
};

export const WithCellErrors: Story = {
  args: {
    rows: [
      { id: '1', sourceCode: '', unit: 'MTR', factor: '', selected: false },
      ...seedRows.slice(1),
    ],
    errors: { '1/sourceCode': 'Enter a code.', '1/factor': 'Enter a factor.' },
  },
};
