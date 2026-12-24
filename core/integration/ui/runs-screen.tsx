import type { CSSProperties } from 'react';
import type { Health } from '@loomtiq/contracts';
import { Select, Stack } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { CloseDeliveryDialog } from './close-delivery-dialog';
import { DeliveryDetailCard } from './delivery-detail-card';
import { DeliveryProblem } from './delivery-problem';
import { ErrorQueueCard } from './error-queue-card';
import type { IntegrationApi } from './integration-api';
import { OpenErrorsCard } from './open-errors-card';
import { RecentRunsCard } from './recent-runs-card';
import { useRunsScreen } from './use-runs-screen';

const runsCrumbs: Crumb[] = [
  { labelKey: 'integration.crumb' },
  { labelKey: 'integration.runs.crumb' },
];

const cardPairStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 480px), 1fr))',
  gap: 16,
  alignItems: 'start',
};

const ALL_CONNECTIONS = 'all';

export interface RunsScreenProps {
  api: IntegrationApi;
  /** The connection to start with. Without it: all of them. */
  connectionId?: string;
  /** Without it a user may look at the queue and act on nothing. */
  canAct: boolean;
}

function ConnectionFilter({
  connectionId,
  connections,
  isDisabled,
  onChange,
}: {
  connectionId: string | undefined;
  connections: Health['rows'];
  isDisabled: boolean;
  onChange: (connectionId: string | undefined) => void;
}) {
  const t = useMessages();
  const options = connections.map(({ connection }) => ({
    value: connection.id,
    label: connection.name,
  }));
  const isListed = options.some(({ value }) => value === connectionId);
  return (
    <Select
      aria-label={t('integration.flows.filter')}
      width="compact"
      value={connectionId ?? ALL_CONNECTIONS}
      disabled={isDisabled}
      options={[
        { value: ALL_CONNECTIONS, label: t('integration.flows.allConnections') },
        ...options,
        // Its name is not known until the health is read.
        ...(connectionId === undefined || isListed
          ? []
          : [{ value: connectionId, label: t('integration.runs.thisConnection') }]),
      ]}
      onChange={(chosen) => onChange(chosen === ALL_CONNECTIONS ? undefined : chosen)}
    />
  );
}

/** The documents that did not reach the external system with what a person can do about each, and the recent runs. */
export function RunsScreen({ api, connectionId: startConnectionId, canAct }: RunsScreenProps) {
  const t = useMessages();
  const page = useRunsScreen(api, startConnectionId);
  const { closing, commands, opened } = page;
  return (
    <PageFrame
      crumbs={runsCrumbs}
      titleKey="integration.runs.title"
      subtitle={t('integration.runs.subtitle')}
      actions={
        <ConnectionFilter
          connectionId={page.connectionId}
          connections={page.health.rows}
          isDisabled={commands.isLocked}
          onChange={page.chooseConnection}
        />
      }
    >
      <Stack>
        {closing === null ? <DeliveryProblem commands={commands} /> : null}
        <ErrorQueueCard
          queue={page.queue}
          commands={commands}
          canAct={canAct}
          openedId={opened?.deliveryId}
          onOpen={page.open}
          onAskToClose={page.openDialog}
        />
        <div style={cardPairStyle}>
          {opened === null ? null : (
            <DeliveryDetailCard
              key={opened.deliveryId}
              delivery={opened}
              opened={page.detail}
              isLocked={commands.isLocked}
              onMarkPosted={
                canAct ? () => page.openDialog({ kind: 'markPosted', delivery: opened }) : null
              }
            />
          )}
          <OpenErrorsCard connections={page.health.rows} hasFailed={page.health.hasFailed} />
        </div>
        <RecentRunsCard api={api} connectionId={page.connectionId} />
      </Stack>
      {closing === null ? null : (
        <CloseDeliveryDialog closing={closing} commands={commands} onCancel={page.closeDialog} />
      )}
    </PageFrame>
  );
}
