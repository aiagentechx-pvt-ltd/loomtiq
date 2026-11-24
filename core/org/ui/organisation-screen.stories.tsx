import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { OrganisationData } from '@loomtiq/contracts';
import type { ActionGrant } from '@loomtiq/ui/form';
import { Button, translate } from '@loomtiq/ui/shell';
import { MemoryOrganisationApi } from './memory-organisation-api';
import type { OrganisationApi } from './organisation-api';
import { OrganisationScreen } from './organisation-screen';

const manager: readonly ActionGrant[] = [
  { module: 'master-data', menu: 'organisation', actions: ['view', 'save', 'edit'] },
];

const viewOnly: readonly ActionGrant[] = [
  { module: 'master-data', menu: 'organisation', actions: ['view'] },
];

const northwind: OrganisationData = {
  id: '0199b2a0-7c31-7abc-8def-000000000001',
  code: 'NW',
  name: 'Northwind',
  version: 1,
  createdAt: '2026-10-26T03:44:00.000Z',
  createdBy: 'dev@example.com',
  updatedAt: '2026-10-26T03:44:00.000Z',
  updatedBy: 'dev@example.com',
};

function Demo({
  grants,
  record,
  simulate = false,
}: {
  grants: readonly ActionGrant[];
  record: OrganisationData | null;
  simulate?: boolean;
}) {
  const [api] = useState(() => new MemoryOrganisationApi(record));
  return (
    <>
      <OrganisationScreen api={api} grants={grants} />
      {simulate ? (
        <Button
          onClick={() => {
            api.touch('Northwind (newer)');
          }}
        >
          {translate('conflict.simulate')}
        </Button>
      ) : null}
    </>
  );
}

const meta = {
  title: 'Organisation',
  component: OrganisationScreen,
} satisfies Meta<typeof OrganisationScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WorkingExample: Story = {
  args: {
    api: new MemoryOrganisationApi(northwind),
    grants: manager,
  },
  render: () => <Demo grants={manager} record={northwind} simulate />,
};

export const ViewOnly: Story = {
  args: {
    api: new MemoryOrganisationApi(northwind),
    grants: viewOnly,
  },
  render: () => <Demo grants={viewOnly} record={northwind} />,
};

export const Create: Story = {
  args: {
    api: new MemoryOrganisationApi(null),
    grants: manager,
  },
  render: () => <Demo grants={manager} record={null} />,
};

const refused = { ok: false as const, failure: { code: 'WRITE-001', message: 'Not available.' } };

const neverLoads: OrganisationApi = {
  load: () => new Promise(() => undefined),
  create: () => refused,
  update: () => refused,
  history: () => [],
};

const failsToLoad: OrganisationApi = { ...neverLoads, load: () => ({ ok: false }) };

export const Loading: Story = {
  args: { api: neverLoads, grants: manager },
};

export const DidNotLoad: Story = {
  args: { api: failsToLoad, grants: manager },
};
