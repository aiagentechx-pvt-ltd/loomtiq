import type { Meta, StoryObj } from '@storybook/react-vite';
import { translate as t } from '../i18n/translate';
import { PageHeader } from '../components/list';

const meta = { title: 'PageHeader', component: PageHeader } satisfies Meta<typeof PageHeader>;
export default meta;
type Story = StoryObj<typeof meta>;
export const TitleAndPrimaryAction: Story = {
  args: {
    titleKey: 'list.entity.Notes',
    primaryKey: 'page.primary',
    primaryVars: { entity: t('list.entity.material') },
  },
};
export const ScopeNote: Story = {
  args: {
    titleKey: 'list.entity.Notes',
    scopeNote: t('page.scopeNote', { organisation: 'Northwind Foods' }),
  },
};
