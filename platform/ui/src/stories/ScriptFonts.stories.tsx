import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScriptSamples } from './script-samples';

const meta = { title: 'ScriptFonts', component: ScriptSamples } satisfies Meta<
  typeof ScriptSamples
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FourScripts: Story = {};
