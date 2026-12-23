import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { MemoryPlaceRuleApi } from './memory-place-rule-api';
import {
  placeRuleSampleReads,
  placeRuleSampleUse,
  placeRuleSampleZones,
} from './place-rule-sample';
import { PlaceRulesScreen } from './place-rules-screen';

const meta = {
  title: 'Inventory/Place rules screen',
  component: PlaceRulesScreen,
  args: {
    api: new MemoryPlaceRuleApi(),
    canSave: true,
    zones: placeRuleSampleZones,
    usedByPlace: placeRuleSampleUse,
  },
} satisfies Meta<typeof PlaceRulesScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A place with room, one over capacity in words, and one with no zone. */
export const Rules: Story = {};

/** A person who may not save sees the table without the Edit buttons. */
export const ReadOnly: Story = { args: { canSave: false } };

/** Edit opens the dialog on the place's zone and capacity. */
export const EditDialog: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Edit STO-A1' }));
  },
};

/** A place with no rule of its own opens on the values it takes from the place above. */
export const FirstRuleDialog: Story = {
  args: {
    placeReads: placeRuleSampleReads,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('combobox', { name: 'Set the zone of a place' }));
    await userEvent.click(await within(document.body).findByTitle('STO/A1/01'));
  },
};

/** The zone filter on "No zone" lists every place no zone applies to, also one with no rule. */
export const PlacesWithNoZone: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('combobox', { name: 'Zone' }));
    await userEvent.click(await within(document.body).findByTitle('No zone: takes any status'));
  },
};

/** Nothing is listed yet. */
export const Empty: Story = { args: { api: new MemoryPlaceRuleApi([]) } };
