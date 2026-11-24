import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { useState } from 'react';
import { BulkActionBar } from '../components/list';
import { ConfirmDialog } from '../components/dialogs';

const meta = { title: 'BulkActionBar', component: BulkActionBar } satisfies Meta<
  typeof BulkActionBar
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Hidden: Story = { args: { count: 0 } };
export const ThreeSelected: Story = { args: { count: 3 } };
function ConfirmDeactivateStory() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <BulkActionBar count={3} onDeactivate={() => setOpen(true)} />
      <ConfirmDialog
        open={open}
        titleKey="list.bulk.deactivateTitle"
        body={t('list.deactivate.body')}
        confirmKey="list.bulk.deactivate"
        whereUsed={[
          {
            key: '1',
            label: t('list.deactivate.whereUsed', {
              code: 'ITM-10428',
              count: 2,
              orders: 'PO-88421, PO-88440',
            }),
          },
        ]}
        onConfirm={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

export const ConfirmDeactivate: Story = {
  args: { count: 3 },
  render: () => <ConfirmDeactivateStory />,
};
