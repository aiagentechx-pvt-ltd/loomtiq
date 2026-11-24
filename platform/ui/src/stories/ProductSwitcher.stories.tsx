import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProductSwitcher } from '../shell/shell';

const meta = { title: 'ProductSwitcher', component: ProductSwitcher } satisfies Meta<
  typeof ProductSwitcher
>;
export default meta;
type Story = StoryObj<typeof meta>;
const current = { id: 'loomtiq', labelKey: 'shell.product.loomtiq' as const, current: true };
export const CurrentProduct: Story = {
  args: { products: [current, { id: 'sample-a', labelKey: 'shell.product.sampleA' as const }] },
};
export const ThreeProducts: Story = {
  args: {
    products: [
      current,
      { id: 'sample-a', labelKey: 'shell.product.sampleA' as const },
      { id: 'sample-b', labelKey: 'shell.product.sampleB' as const },
    ],
  },
};
export const OneProductOnly: Story = { args: { products: [current] } };
