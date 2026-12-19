import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import type { MoveHandlingUnitsResult, PlaceResult } from '@loomtiq/contracts';
import { inventorySample } from './inventory-sample';
import { MemoryInventoryReadApi } from './memory-inventory-read-api';
import { PutAwayScreen } from './put-away-screen';
import type { PlaceFinder } from './use-place-search';

const api = new MemoryInventoryReadApi();

const storagePlaces = ['STO-A1', 'STO-A2', 'STO-A3'].map((code, index) => ({
  value: `0199b2a0-7c31-7abc-8def-77${String(index + 1).padStart(10, '0')}`,
  label: code,
}));

const placeResult: PlaceResult = {
  commandId: '0199b2a0-7c31-7abc-8def-880000000001',
  movementId: '0199b2a0-7c31-7abc-8def-880000000002',
  lineIds: [],
  lines: [],
};

const unitResult: MoveHandlingUnitsResult = { ...placeResult };

/** Every place fits on the first page; a search keeps the places whose code holds the text. */
const allPlaces: PlaceFinder = async (search) => ({
  rows: storagePlaces.filter((place) => place.label.includes(search ?? '')),
  nextPageToken: null,
});

const meta = {
  title: 'Inventory/Put-away screen',
  component: PutAwayScreen,
  args: {
    api,
    commands: { putAway: async () => placeResult },
    unitCommands: { putAwayUnits: async () => unitResult },
    findPlaces: allPlaces,
    canSave: true,
  },
} satisfies Meta<typeof PutAwayScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Opens the destination list, so the places it holds are on show. */
const openDestinationList: Story['play'] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole('combobox', { name: 'Storage location' }));
};

/** Pallets and loose lines waiting, and the destination list open with its places. */
export const Ready: Story = { play: openDestinationList };

/** More places exist: the destination list ends with Load more. */
export const MorePlaces: Story = {
  args: {
    findPlaces: async () => ({ rows: storagePlaces, nextPageToken: 'next-page' }),
  },
  play: openDestinationList,
};

/** The first page of places failed: the error with Try again shows. */
export const PlacesFailed: Story = {
  args: { findPlaces: () => Promise.reject(new Error('offline')) },
};

/** Stock held by quality: the tab is view-only, with no Pick and no destination bar. */
export const QcHold: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('tab', { name: 'QC hold' }));
  },
};

/** Without the whole-unit command a pallet cannot be picked; loose lines still can. */
export const WithoutUnitCommands: Story = {
  args: { unitCommands: undefined },
};

/** Without the put-away save right the table is read-only. */
export const ReadOnly: Story = { args: { canSave: false } };

/** Nothing is waiting: the empty state shows. */
export const Empty: Story = {
  args: { api: new MemoryInventoryReadApi({ ...inventorySample, putAwayQueue: [] }) },
};

/** The queue could not be read: the error with Try again shows. */
export const QueueFailed: Story = {
  args: {
    api: Object.assign(new MemoryInventoryReadApi(), {
      putAwayQueue: () => Promise.reject(new Error('offline')),
    }),
  },
};
