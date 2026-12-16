import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { useState } from 'react';
import { Button, Select } from '../components/controls';
import { BulkActionBar } from '../components/list';
import { ConfirmDialog } from '../components/dialogs';

const meta = { title: 'BulkActionBar', component: BulkActionBar } satisfies Meta<
  typeof BulkActionBar
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Hidden: Story = { args: { count: 0 } };
export const ThreeSelected: Story = { args: { count: 3 } };
export const CustomActions: Story = {
  args: {
    count: 4,
    showDeactivate: false,
    showExport: false,
    actions: [
      { key: 'assign', label: 'Assign', onClick: () => {} },
      { key: 'ignore', label: 'Ignore', onClick: () => {} },
      { key: 'retry', label: 'Retry selected (4)', primary: true, onClick: () => {} },
    ],
  },
};
function LeadingSlotStory() {
  const [disposition, setDisposition] = useState('claim');
  return (
    <BulkActionBar
      count={2}
      showDeactivate={false}
      showExport={false}
      onClear={() => {}}
      leading={
        <>
          <span>{t('reportFilters.story.applyToSelected')}</span>
          <Select
            aria-label={t('reportFilters.story.disposition')}
            variant="filled"
            value={disposition}
            options={[
              { value: 'claim', label: 'Claim from supplier' },
              { value: 'reject', label: 'Reject at gate' },
            ]}
            onChange={setDisposition}
          />
          <Button primary onClick={() => {}}>
            {t('reportFilters.story.apply')}
          </Button>
        </>
      }
    />
  );
}

export const Leading: Story = {
  args: { count: 2 },
  render: () => <LeadingSlotStory />,
};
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
