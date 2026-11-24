import type { Meta, StoryObj } from '@storybook/react-vite';
import { z } from 'zod';
import { EntityForm } from '../form/entity-form';

const schema = z.object({
  code: z.string().min(1, 'Code is required.'),
  title: z.string().min(1, 'Title is required.'),
});

const meta = { title: 'EntityForm', component: EntityForm } satisfies Meta<typeof EntityForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Create: Story = {
  args: {
    schema,
    defaultValues: { code: '', title: '' },
    fields: [
      { name: 'code', labelKey: 'form.field.code', required: true },
      { name: 'title', labelKey: 'form.field.title', required: true },
    ],
    onSubmit: () => undefined,
    onCancel: () => undefined,
  },
};
