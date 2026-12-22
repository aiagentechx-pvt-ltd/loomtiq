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

const unitResult: MoveHandlingUnitsResult = { ...placeResult, lines: [] };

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

/** Opens the picker of the first row with Change, and the list of places in it. */
const openFirstRowPicker: Story['play'] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  const [change] = await canvas.findAllByRole('button', { name: /^Change the place of/ });
  if (change === undefined) {
    throw new Error('The queue has no row to change.');
  }
  await userEvent.click(change);
  await userEvent.click(await canvas.findByRole('combobox', { name: /^Storage location for/ }));
};

/**
 * The full screen: the header with its two turned-off actions, the queue with its footnote, and
 * the Rack card with the forklift queue and the handheld line. The first row's picker is open.
 */
export const Ready: Story = { play: openFirstRowPicker };

/** A suggestion client is given: each pallet shows its suggested bin and the reasons, and Accept suggestions shows. */
export const WithSuggestions: Story = {
  args: {
    placeRules: {
      suggest: async ({ handlingUnitIds }) =>
        handlingUnitIds.map((handlingUnitId, index) => ({
          handlingUnitId,
          place:
            index === 1
              ? null
              : {
                  id: storagePlaces[0]?.value ?? handlingUnitId,
                  code: storagePlaces[0]?.label ?? '',
                  path: 'Store / STO-A1',
                  zoneKey: 'zone_a',
                  used: 1,
                  capacityUnits: 4,
                  reasonKeys: ['zone_matches_status', 'has_room'],
                },
          noPlace: index === 1 ? 'every_place_full' : null,
        })),
    },
  },
};

/** Under 900px wide the Rack card wraps below the queue. */
export const Narrow: Story = {
  decorators: [
    (StoryComponent) => (
      <div style={{ width: 800 }}>
        <StoryComponent />
      </div>
    ),
  ],
};

/** More places exist: the picker ends with Load more. */
export const MorePlaces: Story = {
  args: {
    findPlaces: async () => ({ rows: storagePlaces, nextPageToken: 'next-page' }),
  },
  play: openFirstRowPicker,
};

/** Two rows were given a place and picked: their codes show in bold and the footer is on. */
export const PlacesChosen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const changes = await canvas.findAllByRole('button', { name: /^Change the place of/ });
    for (const [index, change] of changes.slice(0, 2).entries()) {
      await userEvent.click(change);
      await userEvent.click(await canvas.findByRole('combobox', { name: /^Storage location for/ }));
      await userEvent.click(
        await within(document.body).findByTitle(storagePlaces[index]?.label ?? ''),
      );
    }
    const picks = await canvas.findAllByRole('checkbox', { name: /^Select / });
    for (const pick of picks.slice(0, 2)) {
      await userEvent.click(pick);
    }
  },
};

/** Chooses the first storage place for the first row, so the Rack card reads its rack. */
const chooseFirstPlace: Story['play'] = async (context) => {
  const canvas = within(context.canvasElement);
  const [change] = await canvas.findAllByRole('button', { name: /^Change the place of/ });
  if (change === undefined) {
    throw new Error('The queue has no row to change.');
  }
  await userEvent.click(change);
  await userEvent.click(await canvas.findByRole('combobox', { name: /^Storage location for/ }));
  await userEvent.click(await within(document.body).findByTitle(storagePlaces[0]?.label ?? ''));
};

/** A place was chosen: the Rack card shows its rack, the chosen tile marked and one place locked for a count. */
export const RackShown: Story = { play: chooseFirstPlace };

/** The rack could not be read: the error with Try again shows. */
export const RackFailed: Story = {
  args: {
    api: Object.assign(new MemoryInventoryReadApi(), {
      placeRack: () => Promise.reject(new Error('offline')),
    }),
  },
  play: chooseFirstPlace,
};

/** The chosen place is on no rack: the card says so. */
export const NoRack: Story = {
  args: {
    api: Object.assign(new MemoryInventoryReadApi(), {
      placeRack: () => Promise.resolve({ rack: null, places: [] }),
    }),
  },
  play: chooseFirstPlace,
};

/** The first page of places failed: the error with Try again shows. */
export const PlacesFailed: Story = {
  args: { findPlaces: () => Promise.reject(new Error('offline')) },
  play: openFirstRowPicker,
};

/** Stock held by quality: the tab is view-only, with no Pick and no Change. */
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
