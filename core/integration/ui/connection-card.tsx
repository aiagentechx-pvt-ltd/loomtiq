import type { Health } from '@loomtiq/contracts';
import { Button, RecordCard, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { adapterName, countText, healthLooks, type FlowHealth } from './integration-words';
import { useLastSentText } from './use-last-sent-text';

export type ConnectionHealthRow = Health['rows'][number];

/** What keeps documents from being sent comes first: a pause, open errors, a paused flow, no flow on. */
function cardHealth(row: ConnectionHealthRow): FlowHealth {
  if (row.paused) {
    return 'paused';
  }
  if (row.openErrors > 0) {
    return 'errors';
  }
  if (row.flows.some((flow) => flow.health === 'paused')) {
    return 'paused';
  }
  return row.flows.every((flow) => flow.health === 'off') ? 'off' : 'healthy';
}

interface ConnectionCardProps {
  row: ConnectionHealthRow;
  /** Given only for a user who may open the connection's settings. */
  onOpenSettings?: (connectionId: string) => void;
  /** Given only for a user who may open the error queue. */
  onOpenErrors?: (connectionId: string) => void;
}

/** One connection: its state, what it sent and what waits for a person. */
export function ConnectionCard({ row, onOpenSettings, onOpenErrors }: ConnectionCardProps) {
  const t = useMessages();
  const lastSentText = useLastSentText();
  const look = healthLooks[cardHealth(row)];
  const { id, name } = row.connection;
  return (
    <RecordCard
      title={name}
      subtitle={t('integration.hub.cardSubtitle', {
        adapter: adapterName(row.adapterKey, t),
        branch: row.branch.code,
      })}
      status={<StatusChip tone={look.tone}>{t(look.wordKey)}</StatusChip>}
      facts={[
        { key: 'sent', label: t('integration.hub.sent24h'), value: countText(row.sentLast24h) },
        { key: 'errors', label: t('integration.hub.openErrors'), value: countText(row.openErrors) },
        {
          key: 'lastSent',
          label: t('integration.hub.lastSuccess'),
          value: lastSentText(row.lastSentAt),
        },
      ]}
      actions={
        onOpenSettings || onOpenErrors ? (
          <>
            {onOpenSettings ? (
              <Button
                aria-label={t('integration.hub.settingsOf', { connection: name })}
                onClick={() => onOpenSettings(id)}
              >
                {t('integration.hub.settings')}
              </Button>
            ) : null}
            {onOpenErrors ? (
              <Button
                aria-label={t('integration.hub.errorsOf', {
                  count: countText(row.openErrors),
                  connection: name,
                })}
                onClick={() => onOpenErrors(id)}
              >
                {t('integration.hub.errors', { count: countText(row.openErrors) })}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    />
  );
}
