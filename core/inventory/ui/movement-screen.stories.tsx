import type { Meta, StoryObj } from '@storybook/react-vite';
import type { MovementView } from '@loomtiq/contracts';
import { MemoryInventoryReadApi } from './memory-inventory-read-api';
import { movementSampleIds } from './inventory-sample';
import { MovementScreen } from './movement-screen';

const unknownMovementId = '00000000-0000-4000-8000-000000000000';
const listHref = '/inventory/movements';

/** Resolves to the given answer for every movement, so a story can show a state the sample has not. */
class FixedMovementApi extends MemoryInventoryReadApi {
  constructor(private readonly answer: () => Promise<MovementView | null>) {
    super();
  }

  override movement(): Promise<MovementView | null> {
    return this.answer();
  }
}

const meta = {
  title: 'Inventory/Movement',
  component: MovementScreen,
  args: { api: new MemoryInventoryReadApi(), movementId: movementSampleIds.receipt, listHref },
} satisfies Meta<typeof MovementScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A posted movement with its three lines. */
export const Ready: Story = {};

/** A movement of 120 lines: 50 show, and Load more adds the rest. */
export const MoreLines: Story = { args: { movementId: movementSampleIds.large } };

/** A movement that reverses another one. */
export const Reversal: Story = { args: { movementId: movementSampleIds.reversal } };

/** No movement has this id, or it is outside the user's scope. */
export const NotFound: Story = { args: { movementId: unknownMovementId } };

/** The read failed; Try again loads it again. */
export const Failed: Story = {
  args: { api: new FixedMovementApi(() => Promise.reject(new Error('The read failed.'))) },
};

/** The read has not answered yet. */
export const Loading: Story = {
  args: { api: new FixedMovementApi(() => new Promise<never>(() => undefined)) },
};
