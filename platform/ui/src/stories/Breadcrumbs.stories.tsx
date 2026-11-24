import type { Meta, StoryObj } from '@storybook/react-vite';
import { Breadcrumbs } from '../components/list';

const meta = { title: 'Breadcrumbs', component: Breadcrumbs } satisfies Meta<typeof Breadcrumbs>;
export default meta;
type Story = StoryObj<typeof meta>;
export const List: Story = {
  args: { items: [{ labelKey: 'nav.masterData' }, { labelKey: 'nav.masterData.items' }] },
};
export const EditWithRecordName: Story = {
  args: {
    items: [
      { labelKey: 'nav.masterData' },
      { labelKey: 'nav.masterData.items' },
      { label: 'ITM-10428' },
    ],
  },
};
