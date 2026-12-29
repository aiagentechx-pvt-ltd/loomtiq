import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import type { StockPage } from '@loomtiq/contracts';
import { MemoryInventoryReadApi } from './memory-inventory-read-api';
import type { SavedStockView } from './saved-stock-views';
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

/** Stock lines with lot / unit, quantity, place, state and reserved; the caption counts the lines shown and Load more fetches the next page. Export writes every matching line. */
export const Ready: Story = {};

/** A line is chosen: the card beside the table shows its fields, attributes, its actions and its History, and the footnote names what is available to promise. */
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

/** The host gives saved views. Save view stores the filters and the grouping under a name. */
export const SavedViews: Story = {
  render: function SavedViewsStory(args) {
    const [views, setViews] = useState<SavedStockView[]>([]);
    return (
      <StockExplorer
        {...args}
        savedViews={{
          views,
          save: (view) => {
            setViews((current) => [...current.filter((saved) => saved.name !== view.name), view]);
            return Promise.resolve();
          },
        }}
      />
    );
  },
};

/** Stock grouped by item and lot. Opening a group shows its lines. */
export const GroupedByItemAndLot: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const groupBy = await canvas.findByRole('combobox', { name: 'Group by' });
    await userEvent.click(groupBy);
    await userEvent.click(await canvas.findByTitle('Item and lot'));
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

const unanswered = () => Promise.reject(new Error('The story sends nothing.'));

/** Move is pressed on a handling unit: it goes whole, so the dialog asks only for the place. */
export const MoveOpened: Story = {
  args: {
    changes: {
      commands: {
        transfer: unanswered,
        changeStatus: unanswered,
        returnFromProduction: unanswered,
      },
      unitCommands: {
        transferUnits: unanswered,
        changeUnitStatus: unanswered,
        returnUnitsFromProduction: unanswered,
      },
      canMove: true,
      canChangeStatus: true,
      findPlaces: () =>
        Promise.resolve({
          rows: [{ value: 'bin-7', label: 'WH1/B/07' }],
          nextPageToken: null,
        }),
    },
  },
  play: async (context) => {
    await LineOpened.play?.(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Move' }));
  },
};

/** Put on hold is pressed on a handling unit: it is held whole, for a reason of the edition's pack. */
export const HoldOpened: Story = {
  args: MoveOpened.args,
  play: async (context) => {
    await LineOpened.play?.(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Put on hold' }));
  },
};
