import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { ReviewDialog } from '../components/dialogs';

const meta = { title: 'ReviewDialog', component: ReviewDialog } satisfies Meta<typeof ReviewDialog>;
export default meta;
type Story = StoryObj<typeof meta>;
const handlers = { onConfirm: () => undefined, onCancel: () => undefined };

export const Review: Story = {
  args: {
    open: true,
    title: 'Save 2 changes?',
    cancelLabel: 'Keep editing',
    confirmLabel: 'Save',
    children: <p>{t('form.confirm.moveBody')}</p>,
    ...handlers,
  },
};

/** Content shown once: a click on the backdrop or Esc leaves it open. */
export const ShownOnce: Story = {
  args: {
    open: true,
    title: 'Code issued',
    cancelLabel: 'Done',
    confirmLabel: 'Copy code',
    keepOpenOnOutside: true,
    children: <p>{t('form.confirm.moveBody')}</p>,
    ...handlers,
  },
};
