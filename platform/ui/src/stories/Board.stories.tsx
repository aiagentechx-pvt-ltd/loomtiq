import type { Meta, StoryObj } from '@storybook/react-vite';
import { Board, BoardCard, BoardColumn } from '../components/board';
import { Button, StatusChip } from '../components/controls';

const meta = { title: 'Board', component: Board } satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = (): void => undefined;

function RequestedColumn() {
  return (
    <BoardColumn title={'Material requested'} count={2}>
      <BoardCard
        title={'INS-4-0981'}
        onOpen={noop}
        flags={<StatusChip tone="warning">{'Due in 2 days'}</StatusChip>}
        lines={[
          { text: 'Characteristic A · Lot L-2292 · 4 of 40 units' },
          { text: 'Laurel Supply · PO-3391', muted: true },
          { text: 'Pallet PAL-0191 on the way · forklift', muted: true },
        ]}
      />
      <BoardCard
        title={'INS-T-0412'}
        onOpen={noop}
        flags={<StatusChip tone="neutral">{'Due Thu'}</StatusChip>}
        lines={[
          { text: 'Characteristic B · Item 18L' },
          { text: 'Northgate Supply · 30 boxes, sample 50 pcs', muted: true },
        ]}
      />
    </BoardColumn>
  );
}

function ReadyColumn() {
  return (
    <BoardColumn title={'Ready to inspect'} count={2}>
      <BoardCard
        title={'INS-4-0977'}
        onOpen={noop}
        flags={<StatusChip tone="error">{'Overdue 6 h'}</StatusChip>}
        lines={[
          { text: 'Characteristic A · Lot L-2291 · 6 units' },
          { text: 'Meridian Stores · place INS-P1', muted: true },
        ]}
        actions={<Button primary>{'Start'}</Button>}
      />
      <BoardCard
        title={'INS-L-0233'}
        onOpen={noop}
        flags={<StatusChip tone="neutral">{'Due today'}</StatusChip>}
        lines={[{ text: 'Lab · Lot L-2291 · 3 samples' }, { text: 'Lab bench 2', muted: true }]}
        actions={<Button>{'Start'}</Button>}
      />
    </BoardColumn>
  );
}

function InProgressColumn() {
  return (
    <BoardColumn title={'In progress'} count={1}>
      <BoardCard
        title={'INS-4-0975'}
        onOpen={noop}
        flags={<StatusChip tone="info">{'8 / 12 units'}</StatusChip>}
        lines={[
          { text: 'Characteristic A · Lot L-2288' },
          { text: 'Priya · machine 1', muted: true },
        ]}
      />
    </BoardColumn>
  );
}

function AwaitingColumn() {
  return (
    <BoardColumn title={'Awaiting decision'} count={null}>
      <BoardCard
        title={'Lot L-2292'}
        onOpen={noop}
        flags={<StatusChip tone="warning">{'2 units failed'}</StatusChip>}
        lines={[
          { text: 'All 4 tests complete' },
          { text: 'Partial release suggested', muted: true },
        ]}
        actions={<Button primary>{'Decide'}</Button>}
      />
    </BoardColumn>
  );
}

export const Worklist: Story = {
  render: () => (
    <Board>
      <RequestedColumn />
      <ReadyColumn />
      <InProgressColumn />
      <AwaitingColumn />
    </Board>
  ),
};

export const EmptyColumn: Story = {
  render: () => (
    <Board>
      <BoardColumn title={'In progress'} count={0} />
    </Board>
  ),
};
