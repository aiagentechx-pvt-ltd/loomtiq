import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { EmptyState } from '../components/states';

const meta = { title: 'EmptyState', component: EmptyState } satisfies Meta<typeof EmptyState>;
export default meta;
type Story = StoryObj<typeof meta>;
export const NothingYet: Story = {
  args: {
    kind: 'nothing-yet',
    titleKey: 'list.empty.title',
    titleVars: { entity: t('list.entity.notes') },
  },
};
export const FirstTime: Story = {
  args: {
    kind: 'first-time',
    titleKey: 'list.empty.title',
    titleVars: { entity: t('list.entity.notes') },
    actionKey: 'list.empty.action',
    actionVars: { entity: t('list.entity.material') },
  },
};
export const Filtered: Story = {
  args: {
    kind: 'no-match',
    titleKey: 'list.empty.filtered',
    titleVars: { entity: t('list.entity.notes') },
    actionKey: 'list.clearFilters',
  },
};
export const AllDone: Story = {
  args: { kind: 'all-done', titleKey: 'access.branchRequests.empty.waiting' },
};
export const Compact: Story = {
  args: { kind: 'nothing-yet', titleKey: 'list.empty.title', compact: true },
};
