import type { Meta, StoryObj } from '@storybook/react-vite';
import { ColumnPair, MainAside } from '../components/column-pair';
import { Button } from '../form/entry';
import { SectionCard } from '../components/section-card';

const meta = { title: 'SectionCard', component: SectionCard } satisfies Meta<typeof SectionCard>;
export default meta;
type Story = StoryObj<typeof meta>;
export const TitleOnly: Story = {
  args: { title: 'Gate passes', children: <p>{'Nothing waiting at the gate.'}</p> },
};
export const WithCount: Story = {
  args: {
    title: 'Gate passes',
    headerEnd: <span>{'12 open'}</span>,
    children: <p>{'Rows here.'}</p>,
  },
};
export const Inset: Story = {
  args: { title: 'Totals', variant: 'inset', children: <p>{'40 packages, 1,250 MTR'}</p> },
};
export const InsetInsideCard: Story = {
  args: { title: 'Receipt' },
  render: () => (
    <SectionCard title={'Receipt'} headerEnd={<span>{'3 lines'}</span>}>
      <SectionCard title={'Totals'} variant="inset">
        <p>{'40 packages'}</p>
      </SectionCard>
    </SectionCard>
  ),
};
export const TwoColumns: Story = {
  args: { title: 'Two columns' },
  render: () => (
    <ColumnPair
      first={
        <SectionCard title={'Arrived'} headerEnd={<span>5</span>}>
          <p>{'Left column'}</p>
        </SectionCard>
      }
      second={
        <SectionCard title={'Waiting'} headerEnd={<span>2</span>}>
          <p>{'Right column'}</p>
        </SectionCard>
      }
    />
  ),
};
export const MainWithAside: Story = {
  args: { title: 'Main and aside' },
  render: () => (
    <MainAside
      main={
        <SectionCard title={'Put-away tasks'} headerEnd={<span>8</span>}>
          <table className="lq-plan-table">
            <tbody>
              <tr aria-selected="true">
                <td>{'Package 001'}</td>
                <td>{'Bin A-01'}</td>
              </tr>
              <tr>
                <td>{'Package 002'}</td>
                <td>{'Bin A-02'}</td>
              </tr>
            </tbody>
          </table>
        </SectionCard>
      }
      aside={
        <SectionCard title={'Bin A-01'} headerEnd={<small>{'Updated just now'}</small>}>
          <p>{'Room for 30 more packages.'}</p>
        </SectionCard>
      }
    />
  ),
};
/** A dashboard card: one padding, no line under the title. */
export const Plain: Story = {
  args: {
    title: 'Material pipeline right now',
    variant: 'plain',
    headerEnd: 'Packages',
    children: <p>{'Bars here.'}</p>,
  },
};
/** Links to the full lists, where another card has its caption. */
export const PlainWithLinks: Story = {
  args: {
    title: 'Needs a decision',
    variant: 'plain',
    headerEnd: (
      <nav aria-label={'Full lists'}>
        <Button kind="link" size="small">
          {'Inbound'}
        </Button>
        <Button kind="link" size="small">
          {'Stock counts'}
        </Button>
      </nav>
    ),
    children: <p>{'Rows here.'}</p>,
  },
};
