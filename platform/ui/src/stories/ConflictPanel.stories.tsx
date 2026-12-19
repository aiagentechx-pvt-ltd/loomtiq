import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { ConflictPanel } from '../components/conflict';

const meta = { title: 'ConflictPanel', component: ConflictPanel } satisfies Meta<
  typeof ConflictPanel
>;
export default meta;
type Story = StoryObj<typeof meta>;
const handlers = {
  onReapply: () => undefined,
  onReapplyAll: () => undefined,
  onSave: () => undefined,
};
const changedBy = 'Sync integration';
const changedAt = '2026-10-26T03:44:00.000Z';
export const Banner: Story = { args: { changedBy, changedAt, fields: [], ...handlers } };
export const ChangedField: Story = {
  args: {
    changedBy,
    changedAt,
    fields: [
      {
        id: 'process',
        label: t('form.field.processType'),
        latest: 'Sew',
        userEdited: false,
        serverChanged: true,
        previous: 'Cut',
      },
    ],
    ...handlers,
  },
};
export const Reapply: Story = {
  args: {
    changedBy,
    changedAt,
    fields: [
      {
        id: 'name',
        label: t('form.field.name'),
        latest: 'Harbour Supplies',
        userValue: 'Harbour',
        userEdited: true,
        serverChanged: true,
      },
    ],
    ...handlers,
  },
};
export const ReapplyAll: Story = {
  args: {
    changedBy,
    changedAt,
    fields: [
      {
        id: 'name',
        label: t('form.field.name'),
        latest: 'Harbour Supplies',
        userValue: 'Harbour',
        userEdited: true,
        serverChanged: true,
      },
      {
        id: 'customer',
        label: t('form.field.customer'),
        latest: 'Harbour & Co',
        userValue: 'Northwind',
        userEdited: true,
        serverChanged: false,
      },
    ],
    ...handlers,
  },
};
