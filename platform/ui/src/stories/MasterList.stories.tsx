import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { MasterList } from '../components/list';

const meta = { title: 'MasterList', component: MasterList } satisfies Meta<typeof MasterList>;
export default meta;
type Story = StoryObj<typeof meta>;
const columns = [
  { field: 'code', headerName: t('form.field.code'), type: 'text' as const },
  { field: 'name', headerName: t('form.field.name'), type: 'text' as const },
  { field: 'updated', headerName: t('form.field.effectiveFrom'), type: 'dateTime' as const },
];
const rows = [{ code: 'ITM-10428', name: 'Harbour Textiles', updated: '2026-10-26T03:44:00.000Z' }];
const shared = {
  entityKey: 'list.entity.notes' as const,
  entityTitleKey: 'list.entity.Notes' as const,
  columns,
};
export const Populated: Story = { args: { ...shared, rows, status: 'ready', empty: 'none' } };
export const Empty: Story = { args: { ...shared, rows: [], status: 'ready', empty: 'first' } };
export const FilteredEmpty: Story = {
  args: { ...shared, rows: [], status: 'ready', empty: 'filtered' },
};
export const Loading: Story = { args: { ...shared, status: 'loading' } };
export const Error: Story = { args: { ...shared, status: 'error' } };
