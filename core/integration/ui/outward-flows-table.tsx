import { DirectionChip, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ConnectionHealthRow } from './connection-card';
import { countText, flowWords, healthLooks } from './integration-words';
import { useLastSentText } from './use-last-sent-text';

const COLUMN_COUNT = 8;

function FlowHeaders() {
  const t = useMessages();
  return (
    <tr>
      <th scope="col">{t('integration.flows.column.flow')}</th>
      <th scope="col">{t('integration.flows.column.connection')}</th>
      <th scope="col">{t('integration.flows.column.owner')}</th>
      <th scope="col">{t('integration.flows.column.trigger')}</th>
      <th scope="col">{t('integration.hub.lastSuccess')}</th>
      <th scope="col" className="lq-qty">
        {t('integration.hub.sent24h')}
      </th>
      <th scope="col" className="lq-qty">
        {t('integration.hub.openErrors')}
      </th>
      <th scope="col">{t('integration.flows.column.health')}</th>
    </tr>
  );
}

interface FlowRowProps {
  row: ConnectionHealthRow;
  flow: ConnectionHealthRow['flows'][number];
}

function FlowRow({ row, flow }: FlowRowProps) {
  const t = useMessages();
  const lastSentText = useLastSentText();
  const words = flowWords[flow.flowKey];
  const look = healthLooks[flow.health];
  return (
    <tr>
      <td>{t(words.nameKey)}</td>
      <td>
        {t('integration.flows.connection', {
          connection: row.connection.name,
          branch: row.branch.code,
        })}
      </td>
      <td>{t('integration.flows.ownerLoomtiq')}</td>
      <td>{t(words.triggerKey)}</td>
      <td>{lastSentText(flow.lastSentAt)}</td>
      <td className="lq-qty">{countText(flow.sentLast24h)}</td>
      <td className="lq-qty">{countText(flow.openErrors)}</td>
      <td>
        <StatusChip tone={look.tone}>{t(look.wordKey)}</StatusChip>
      </td>
    </tr>
  );
}

/** Every outward flow of the connections given, one row for each connection and flow. */
export function OutwardFlowsTable({
  connections,
}: {
  connections: readonly ConnectionHealthRow[];
}) {
  const t = useMessages();
  const flowCount = connections.reduce((total, { flows }) => total + flows.length, 0);
  const outwardText = t(
    flowCount === 1 ? 'integration.flows.outwardOne' : 'integration.flows.outward',
    { count: flowCount },
  );
  return (
    <table className="lq-plan-table" aria-label={t('integration.flows.table')}>
      <thead>
        <FlowHeaders />
      </thead>
      <tbody>
        <tr>
          <th scope="rowgroup" colSpan={COLUMN_COUNT}>
            <DirectionChip direction="out" /> {outwardText}
          </th>
        </tr>
        {connections.flatMap((row) =>
          row.flows.map((flow) => (
            <FlowRow key={`${row.connection.id}:${flow.flowKey}`} row={row} flow={flow} />
          )),
        )}
      </tbody>
    </table>
  );
}
