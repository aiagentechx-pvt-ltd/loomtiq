import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Select } from '../components/controls';
import { ReportFilterField, ReportFilters } from '../components/list';
import { translate as t } from '../i18n/translate';

const meta = {
  title: 'ReportFilters',
  component: ReportFilters,
} satisfies Meta<typeof ReportFilters>;
export default meta;
type Story = StoryObj<typeof meta>;

function InspectionFilters() {
  const [period, setPeriod] = useState('90');
  const [buyer, setBuyer] = useState('all');
  const [material, setMaterial] = useState('fabric');
  return (
    <ReportFilters
      actions={[
        {
          key: 'export',
          label: t('reportFilters.story.export'),
          export: true,
          onClick: () => {},
        },
      ]}
    >
      <ReportFilterField labelKey="reportFilters.story.period">
        <Select
          aria-label={t('reportFilters.story.period')}
          variant="filled"
          value={period}
          options={[
            { value: '90', label: 'Last 90 days' },
            { value: '30', label: 'Last 30 days' },
          ]}
          onChange={setPeriod}
        />
      </ReportFilterField>
      <ReportFilterField labelKey="reportFilters.story.buyer">
        <Select
          aria-label={t('reportFilters.story.buyer')}
          variant="filled"
          value={buyer}
          options={[
            { value: 'all', label: 'All buyers' },
            { value: 'me', label: 'My buys' },
          ]}
          onChange={setBuyer}
        />
      </ReportFilterField>
      <ReportFilterField labelKey="reportFilters.story.material">
        <Select
          aria-label={t('reportFilters.story.material')}
          variant="filled"
          value={material}
          options={[
            { value: 'fabric', label: 'Fabric' },
            { value: 'trims', label: 'Trims' },
            { value: 'yarn', label: 'Yarn' },
          ]}
          onChange={setMaterial}
        />
      </ReportFilterField>
    </ReportFilters>
  );
}

export const ThreeFieldsExport: Story = {
  render: () => <InspectionFilters />,
  args: { actions: [] },
};

function ExecutiveFilters() {
  const [period, setPeriod] = useState('30');
  return (
    <ReportFilters
      actions={[
        {
          key: 'export',
          label: t('reportFilters.story.export'),
          export: true,
          onClick: () => {},
        },
        {
          key: 'digest',
          label: 'Schedule digest',
          primary: true,
          onClick: () => {},
        },
      ]}
    >
      <ReportFilterField labelKey="reportFilters.story.period">
        <Select
          aria-label={t('reportFilters.story.period')}
          variant="filled"
          value={period}
          options={[
            { value: '30', label: 'Last 30 days' },
            { value: 'week', label: 'This week' },
          ]}
          onChange={setPeriod}
        />
      </ReportFilterField>
    </ReportFilters>
  );
}

export const WithPrimaryAction: Story = {
  render: () => <ExecutiveFilters />,
  args: { actions: [] },
};
