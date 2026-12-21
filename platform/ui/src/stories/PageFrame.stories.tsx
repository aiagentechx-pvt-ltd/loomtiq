import type { Meta, StoryObj } from '@storybook/react-vite';
import { KpiTile, KpiTiles } from '../components/kpi-tile';
import { SectionCard } from '../components/section-card';
import { PageFrame } from '../shell/page-frame';

const meta = { title: 'PageFrame', component: PageFrame } satisfies Meta<typeof PageFrame>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A tile row and two cards: the frame body puts one token gap between them. Shoot at 1440. */
export const SpacedBody: Story = {
  args: {
    crumbs: [],
    titleKey: 'nav.purchasing.orders',
    subtitle: 'Three blocks, one gap between each.',
    children: (
      <>
        <KpiTiles>
          <KpiTile label="Open tasks" value="21" detail="6 urgent" />
          <KpiTile label="Available" value="1,250 MTR" tone="teal" />
        </KpiTiles>
        <SectionCard title={'Next up'}>
          <p>{'First card.'}</p>
        </SectionCard>
        <SectionCard title={'Watch out'}>
          <p>{'Second card.'}</p>
        </SectionCard>
      </>
    ),
  },
};
