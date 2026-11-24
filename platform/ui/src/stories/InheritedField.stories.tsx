import type { Meta, StoryObj } from '@storybook/react-vite';
import { InheritedField } from '../components/fields';

const meta = { title: 'InheritedField', component: InheritedField } satisfies Meta<
  typeof InheritedField
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const FromTheSection: Story = {
  args: {
    labelKey: 'form.field.section',
    value: 'Assembly',
    captionKey: 'form.inherited.fromSection',
  },
};
