import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState, type RefObject } from 'react';
import { StatusChip } from '../components/controls';
import { FactList } from '../components/fact-list';
import { PageHeader } from '../components/list';
import {
  MasterDetail,
  MasterDetailList,
  MasterDetailPanel,
  PlanTableCard,
  Stack,
  type MasterDetailHandle,
} from '../form/entry';

function SampleTable({
  rowRef,
  onSelectRow,
}: {
  rowRef: RefObject<HTMLButtonElement | null>;
  onSelectRow: () => void;
}) {
  return (
    <PlanTableCard label={'ITEM-A · Navy — lots and packages'}>
      <table className="lq-plan-table">
        <thead>
          <tr>
            <th scope="col">{'Package'}</th>
            <th scope="col">{'Qty'}</th>
            <th scope="col">{'State'}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">
              <button ref={rowRef} type="button" onClick={onSelectRow}>
                {'R-0051'}
              </button>
            </th>
            <td>{'92.4 m'}</td>
            <td>
              <StatusChip tone="primary">{'Allocated'}</StatusChip>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <button type="button" onClick={onSelectRow}>
                {'R-0054'}
              </button>
            </th>
            <td>{'90.8 m'}</td>
            <td>
              <StatusChip tone="success">{'Available'}</StatusChip>
            </td>
          </tr>
        </tbody>
      </table>
    </PlanTableCard>
  );
}

function MasterDetailDemo() {
  const detailRef = useRef<MasterDetailHandle>(null);
  const rowRef = useRef<HTMLButtonElement>(null);
  const [panelOpen, setPanelOpen] = useState(true);

  function selectRow() {
    setPanelOpen(true);
    detailRef.current?.focusPanelHeading();
  }

  function closePanel() {
    setPanelOpen(false);
    rowRef.current?.focus();
  }

  return (
    <Stack gap="medium">
      <PageHeader
        titleKey="nav.inventory.stock"
        scopeNote={'Every package with one clear state. Select a row to see its history.'}
        primaryKey="list.export"
        onPrimary={() => undefined}
      />
      <MasterDetail ref={detailRef}>
        <MasterDetailList>
          <SampleTable rowRef={rowRef} onSelectRow={selectRow} />
        </MasterDetailList>
        {panelOpen ? (
          <MasterDetailPanel headingId="master-detail-package" onClose={closePanel}>
            <div className="lq-heading-row">
              <h2 id="master-detail-package">{'Package PK-0051'}</h2>
              <StatusChip tone="primary">{'Allocated'}</StatusChip>
            </div>
            <FactList
              entries={[
                { key: 'item', label: 'Item', value: 'TW-2/1-140 Navy' },
                { key: 'lot', label: 'Lot · grade', value: 'L-2291 · A' },
                { key: 'length', label: 'Length', value: '92.4 m' },
              ]}
            />
          </MasterDetailPanel>
        ) : null}
      </MasterDetail>
    </Stack>
  );
}

const meta = {
  title: 'MasterDetail',
  component: MasterDetail,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof MasterDetail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BesideList: Story = {
  args: { children: null },
  render: () => <MasterDetailDemo />,
};

export const Stacked: Story = {
  args: { children: null },
  render: () => <MasterDetailDemo />,
  globals: { viewport: { value: 'mobile2', isRotated: false } },
};
