import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { ErrorState, NoAccessState } from '../components/states';

const meta = { title: 'ErrorState', component: ErrorState } satisfies Meta<typeof ErrorState>;
export default meta;
type Story = StoryObj<typeof meta>;
export const LoadFailed: Story = { args: { titleVars: { Entity: t('list.entity.Notes') } } };
export const Retry: Story = {
  args: { titleVars: { Entity: t('list.entity.Notes') }, onRetry: () => {} },
};
/** The same block for a screen the user cannot open. */
export const NoAccess: Story = {
  render: () => <NoAccessState size="page" message={t('support.noAccess')} />,
};
