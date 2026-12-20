import type { Meta, StoryObj } from '@storybook/react-vite';
import type { StockSummary } from '@loomtiq/contracts';
import { MemoryInventoryReadApi } from './memory-inventory-read-api';
import { StorekeeperHome } from './storekeeper-home';

/** Answers the stock summary with the given one, so a story can show a state the sample has not. */
class FixedSummaryApi extends MemoryInventoryReadApi {
  constructor(private readonly summary: StockSummary) {
    super();
  }

  override stockSummary(): Promise<StockSummary> {
    return Promise.resolve(this.summary);
  }
}

const meta = {
  title: 'Inventory/Storekeeper home',
  component: StorekeeperHome,
  args: { api: new MemoryInventoryReadApi(), onOpenState: () => {} },
} satisfies Meta<typeof StorekeeperHome>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One tile per stock state, greeting a named person; a state held in two units shows the second unit under its total. */
export const Ready: Story = {
  args: { personName: 'Sam Lee' },
};

/** The branch holds no stock yet. */
export const Empty: Story = {
  args: { api: new FixedSummaryApi({ rows: [] }) },
};
