import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { MemoryStockCountApi } from './memory-stock-count-api';
import { OpenCountDialog } from './open-count-dialog';
import type { PlaceFinder } from './use-place-search';

const countPlaces = ['STO-A1', 'STO-A2', 'STO-A3'].map((code, index) => ({
  value: `0199b2a0-7c31-7abc-8def-04${String(index + 1).padStart(10, '0')}`,
  label: code,
}));

const allPlaces: PlaceFinder = async () => ({ rows: countPlaces, nextPageToken: null });

const meta = {
  title: 'Inventory/Open count dialog',
  component: OpenCountDialog,
  args: {
    api: new MemoryStockCountApi(),
    findPlaces: allPlaces,
    onClose: () => {},
    onOpened: () => {},
  },
} satisfies Meta<typeof OpenCountDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** No place is chosen yet: Open count is disabled. */
export const Empty: Story = {};

/** Two places are added through the picker: both show as chosen and Open count is enabled. */
export const PlacesChosen: Story = {
  play: async ({ canvasElement }) => {
    // The dialog is drawn outside the canvas.
    const page = within(canvasElement.ownerDocument.body);
    for (const code of ['STO-A1', 'STO-A2']) {
      await userEvent.click(await page.findByRole('combobox', { name: 'Add a place' }));
      await userEvent.click(await page.findByTitle(code));
    }
  },
};

/** The first page of places failed: the error with Try again shows. */
export const PlacesFailed: Story = {
  args: { findPlaces: () => Promise.reject(new Error('offline')) },
};
