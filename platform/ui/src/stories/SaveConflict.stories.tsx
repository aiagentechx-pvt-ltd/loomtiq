import type { Meta, StoryObj } from '@storybook/react-vite';
import { SaveConflictView } from '../form/save-conflict';
import { translate } from '../i18n/translate';

const meta = {
  title: 'SaveConflict',
  component: SaveConflictView,
} satisfies Meta<typeof SaveConflictView>;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => undefined;

export const Reapply: Story = {
  args: {
    changedBy: 'Demo Manager',
    changedAt: '2026-10-26T03:44:00.000Z',
    fields: [
      {
        id: 'title',
        label: translate('form.field.title'),
        latest: 'Harbour note',
        userValue: 'My title',
        userEdited: true,
        serverChanged: true,
      },
      {
        id: 'code',
        label: translate('form.field.code'),
        latest: 'N-002',
        userEdited: false,
        serverChanged: true,
        previous: 'N-001',
      },
    ],
    onReapply: noop,
    onReapplyAll: noop,
    onSave: noop,
  },
};
