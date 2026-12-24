import { useCallback, useState, type CSSProperties } from 'react';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PlanTableCard,
  SectionCard,
  Select,
  usePagedLoad,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { ConnectionCard, type ConnectionHealthRow } from './connection-card';
import type { IntegrationApi } from './integration-api';
import { countText } from './integration-words';
import { OutwardFlowsTable } from './outward-flows-table';

const hubCrumbs: Crumb[] = [
  { labelKey: 'integration.crumb' },
  { labelKey: 'integration.hub.crumb' },
];

const ALL_CONNECTIONS = 'all';

const cardGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 360px), 1fr))',
  gap: 16,
};

export interface HubScreenProps {
  api: Pick<IntegrationApi, 'health'>;
  /** Given only for a user who may set up a connection. */
  onConnect?: () => void;
  /** Given only for a user who may open the connection's settings. */
  onOpenSettings?: (connectionId: string) => void;
  /** Given only for a user who may open the error queue. With no connection: the whole queue. */
  onOpenErrors?: (connectionId?: string) => void;
}

function HubActions({
  connections,
  onConnect,
  onOpenErrors,
}: Pick<HubScreenProps, 'onConnect' | 'onOpenErrors'> & {
  connections: readonly ConnectionHealthRow[];
}) {
  const t = useMessages();
  const openErrors = connections.reduce((total, row) => total + row.openErrors, 0);
  return (
    <div className="lq-page-actions">
      {onOpenErrors ? (
        <Button onClick={() => onOpenErrors()}>
          {t('integration.hub.errorQueue', { count: countText(openErrors) })}
        </Button>
      ) : null}
      {onConnect ? (
        <Button primary onClick={onConnect}>
          {t('integration.hub.connect')}
        </Button>
      ) : null}
    </div>
  );
}

/** The outward flows, of every connection or of the one picked. */
function FlowsSection({ connections }: { connections: readonly ConnectionHealthRow[] }) {
  const t = useMessages();
  const [connectionId, setConnectionId] = useState(ALL_CONNECTIONS);
  const shown = connections.filter(
    ({ connection }) => connectionId === ALL_CONNECTIONS || connection.id === connectionId,
  );
  return (
    <SectionCard
      title={t('integration.flows.title')}
      headerEnd={
        <Select
          aria-label={t('integration.flows.filter')}
          width="compact"
          value={connectionId}
          options={[
            { value: ALL_CONNECTIONS, label: t('integration.flows.allConnections') },
            ...connections.map(({ connection }) => ({
              value: connection.id,
              label: connection.name,
            })),
          ]}
          onChange={setConnectionId}
        />
      }
    >
      <PlanTableCard label={t('integration.flows.table')}>
        <OutwardFlowsTable connections={shown} />
      </PlanTableCard>
    </SectionCard>
  );
}

/**
 * The connector hub: each connection with its state, what it sent and its open errors, then the
 * health of every outward flow.
 */
export function HubScreen({ api, onConnect, onOpenSettings, onOpenErrors }: HubScreenProps) {
  const t = useMessages();
  const readHealth = useCallback(
    async () => ({ rows: (await api.health()).rows, nextPageToken: null }),
    [api],
  );
  const { state, retry } = usePagedLoad(readHealth);
  const connections = state.kind === 'ready' ? state.rows : [];

  return (
    <PageFrame
      crumbs={hubCrumbs}
      titleKey="integration.hub.title"
      subtitle={t('integration.hub.subtitle')}
      actions={
        connections.length > 0 ? (
          <HubActions connections={connections} onConnect={onConnect} onOpenErrors={onOpenErrors} />
        ) : undefined
      }
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="integration.hub.loadFailed" onRetry={retry} />
      ) : null}
      {state.kind === 'ready' && connections.length === 0 ? (
        <EmptyState
          kind="first-time"
          titleKey="integration.hub.empty"
          actionKey={onConnect ? 'integration.hub.connect' : undefined}
          onAction={onConnect}
        />
      ) : null}
      {connections.length > 0 ? (
        <>
          <SectionCard
            title={t('integration.hub.connections')}
            headerEnd={t('integration.hub.connectionsHint')}
          >
            <div style={cardGridStyle}>
              {connections.map((row) => (
                <ConnectionCard
                  key={row.connection.id}
                  row={row}
                  onOpenSettings={onOpenSettings}
                  onOpenErrors={onOpenErrors}
                />
              ))}
            </div>
          </SectionCard>
          <FlowsSection connections={connections} />
        </>
      ) : null}
    </PageFrame>
  );
}
