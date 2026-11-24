import type { Meta, StoryObj } from '@storybook/react-vite';
import { EntityPage } from '../components/patterns';
import { TextField } from '../components/fields';

const meta = { title: 'EntityPage', component: EntityPage } satisfies Meta<typeof EntityPage>;
export default meta;
type Story = StoryObj<typeof meta>;
export const FullPageEdit: Story = {
  render: () => (
    <EntityPage>
      <TextField labelKey="form.field.name" name="name" value="Harbour Textiles" />
    </EntityPage>
  ),
};
export const StickyActions: Story = {
  render: () => (
    <EntityPage>
      <TextField labelKey="form.field.code" name="code" required showLegend />
    </EntityPage>
  ),
};
