import type { Health } from '@loomtiq/contracts';
import { BarList, SectionCard } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { countText } from './integration-words';

const WHOLE = 100;

/** How many documents wait for a person in each connection. */
export function OpenErrorsCard({
  connections,
  hasFailed,
}: {
  connections: Health['rows'];
  /** The counts could not be read again, so they may be old or missing. */
  hasFailed: boolean;
}) {
  const t = useMessages();
  const total = connections.reduce((sum, { openErrors }) => sum + openErrors, 0);
  return (
    <SectionCard title={t('integration.openErrors.title')}>
      {hasFailed ? <p className="lq-section-note">{t('integration.openErrors.failed')}</p> : null}
      <BarList
        rows={connections.map(({ connection, openErrors }) => ({
          label: connection.name,
          value: countText(openErrors),
          percent: total === 0 ? '0' : String(Math.round((openErrors / total) * WHOLE)),
        }))}
      />
      <p className="lq-section-note">{t('integration.openErrors.note')}</p>
    </SectionCard>
  );
}
