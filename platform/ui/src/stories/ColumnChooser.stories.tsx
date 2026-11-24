import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { ColumnChooser } from '../components/list';

const meta = { title: 'ColumnChooser', component: ColumnChooser } satisfies Meta<
  typeof ColumnChooser
>;
export default meta;
type Story = StoryObj<typeof meta>;
const api = {
  getColumns: () => [
    { colId: 'code', header: t('form.field.code'), visible: true },
    { colId: 'customer', header: t('form.field.customer'), visible: false },
  ],
  setVisible: () => undefined,
};
export const SomeColumnsHidden: Story = { args: { api } };
