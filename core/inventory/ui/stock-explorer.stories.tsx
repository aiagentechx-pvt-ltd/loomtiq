import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import type { StockPage } from '@loomtiq/contracts';
import { MemoryInventoryReadApi } from './memory-inventory-read-api';
import { StockExplorer } from './stock-explorer';

/** Answers every stock search with the given result, so a story can show a state the sample has not. */
class FixedStockApi extends MemoryInventoryReadApi {
  constructor(private readonly answer: () => Promise<StockPage>) {
    super();
  }

  override stock(): Promise<StockPage> {
    return this.answer();
  }
}

/** Fails the state-label read, which the explorer needs before it can draw its filters. */
class FailedLabelsApi extends MemoryInventoryReadApi {
  override stockStateLabels(): ReturnType<MemoryInventoryReadApi['stockStateLabels']> {
    return Promise.reject(new Error('The labels could not be read.'));
  }
}

const meta = {
  title: 'Inventory/Stock explorer',
  component: StockExplorer,
  args: { api: new MemoryInventoryReadApi() },
} satisfies Meta<typeof StockExplorer>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Stock lines with lot / unit, quantity, place, state and reserved; the caption counts the lines shown and Load more fetches the next page. */
export const Ready: Story = {};

/** A line is chosen: the card beside the table shows its fields, attributes, four turned-off actions and its History, and the footnote names what is available to promise. */
export const LineOpened: Story = {
  args: { onOpenAllocation: () => undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [firstLine] = await canvas.findAllByRole('button', { name: 'ITEM-100' });
    if (firstLine === undefined) {
      throw new Error('The explorer shows no ITEM-100 line to open.');
    }
    await userEvent.click(firstLine);
  },
};

/** No stock has been received yet. */
export const Empty: Story = {
  args: { api: new FixedStockApi(() => Promise.resolve({ rows: [], nextPageToken: null })) },
};

/** The read failed; Try again loads it again. */
export const Failed: Story = {
  args: { api: new FixedStockApi(() => Promise.reject(new Error('The read failed.'))) },
};

/** The state labels could not be read; the frame stays and the error shows inside it. */
export const LabelsFailed: Story = {
  args: { api: new FailedLabelsApi() },
};
