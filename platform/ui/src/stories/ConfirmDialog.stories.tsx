import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { ConfirmDialog } from '../components/dialogs';

const meta = { title: 'ConfirmDialog', component: ConfirmDialog } satisfies Meta<
  typeof ConfirmDialog
>;
export default meta;
type Story = StoryObj<typeof meta>;
const handlers = { onConfirm: () => undefined, onCancel: () => undefined };
export const DeactivateWithWhereUsed: Story = {
  args: {
    open: true,
    titleKey: 'form.confirm.deactivateTitle',
    titleVars: { code: 'ITM-10428' },
    body: t('list.deactivate.body'),
    confirmKey: 'list.bulk.deactivate',
    whereUsed: [
      {
        key: '1',
        label: t('list.deactivate.whereUsed', {
          code: 'ITM-10428',
          count: 2,
          orders: 'PO-88421, PO-88440',
        }),
      },
    ],
    ...handlers,
  },
};
export const DangerMoveBranch: Story = {
  args: {
    open: true,
    titleKey: 'form.confirm.moveTitle',
    body: t('form.confirm.moveBody'),
    confirmKey: 'form.confirm.move',
    danger: true,
    expectedCode: 'KT1',
    ...handlers,
  },
};
