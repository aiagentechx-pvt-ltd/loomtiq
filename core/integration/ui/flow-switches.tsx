import {
  outboundRecordKinds,
  type Connection,
  type OutboundRecordKind,
  type SwitchFlowInput,
} from '@loomtiq/contracts';
import {
  Button,
  Checkbox,
  InlineAlert,
  PlanTableCard,
  SectionCard,
  StatusChip,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { Adapter } from './integration-api';
import { flowWords, healthLooks } from './integration-words';

export interface FlowSwitchesProps {
  adapter: Adapter | undefined;
  /** Null while the connection is not saved: then no flow can be switched. */
  connection: Connection | null;
  isLocked: boolean;
  onSwitch: (flow: Omit<SwitchFlowInput, 'commandId'>) => void;
  /** Given only for a user who may open the unit mapping. */
  onOpenMapping?: (connectionId: string) => void;
}

interface FlowRowProps {
  flowKey: OutboundRecordKind;
  state: Connection['flows'][number]['state'];
  isSupported: boolean;
  isLocked: boolean;
  onSwitch: (state: 'on' | 'off') => void;
}

function FlowRow({ flowKey, state, isSupported, isLocked, onSwitch }: FlowRowProps) {
  const t = useMessages();
  const words = flowWords[flowKey];
  return (
    <tr>
      <td>
        {t(words.nameKey)}
        {isSupported ? null : (
          <span className="lq-section-note"> · {t('integration.setup.flows.notSupported')}</span>
        )}
      </td>
      <td>{t('integration.flows.ownerLoomtiq')}</td>
      <td>{t(words.triggerKey)}</td>
      <td>
        <Checkbox
          aria-label={t(words.nameKey)}
          checked={state === 'on'}
          disabled={!isSupported || isLocked}
          onChange={(isOn) => onSwitch(isOn ? 'on' : 'off')}
        />{' '}
        {state === 'paused' ? (
          <StatusChip tone={healthLooks.paused.tone}>{t(healthLooks.paused.wordKey)}</StatusChip>
        ) : null}
      </td>
    </tr>
  );
}

function FlowsTable({
  adapter,
  connection,
  isLocked,
  onSwitch,
}: Omit<FlowSwitchesProps, 'onOpenMapping'>) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('integration.flows.table')}>
      <thead>
        <tr>
          <th scope="col">{t('integration.flows.column.flow')}</th>
          <th scope="col">{t('integration.flows.column.owner')}</th>
          <th scope="col">{t('integration.setup.flows.when')}</th>
          <th scope="col">{t('integration.setup.flows.on')}</th>
        </tr>
      </thead>
      <tbody>
        {outboundRecordKinds.map((flowKey) => (
          <FlowRow
            key={flowKey}
            flowKey={flowKey}
            state={connection?.flows.find((flow) => flow.flowKey === flowKey)?.state ?? 'off'}
            isSupported={adapter?.capabilities.flows.includes(flowKey) ?? true}
            isLocked={isLocked || connection === null}
            onSwitch={(state) =>
              connection !== null &&
              onSwitch({ connectionId: connection.connectionId, flowKey, state })
            }
          />
        ))}
      </tbody>
    </table>
  );
}

/** Every outward flow with its switch. A flow the adapter cannot send stays off and says so. */
export function FlowSwitches({ onOpenMapping, ...table }: FlowSwitchesProps) {
  const t = useMessages();
  const { connection } = table;
  return (
    <SectionCard
      title={t('integration.setup.flows.title')}
      headerEnd={
        onOpenMapping && connection !== null ? (
          <Button onClick={() => onOpenMapping(connection.connectionId)}>
            {t('integration.setup.flows.mapData')}
          </Button>
        ) : undefined
      }
    >
      {connection?.unitMappingsVersion === 0 ? (
        <InlineAlert tone="warning" title={t('integration.setup.flows.mapFirst')} />
      ) : null}
      <p className="lq-section-note">
        {t(
          connection === null
            ? 'integration.setup.flows.saveFirst'
            : 'integration.setup.flows.offNote',
        )}
      </p>
      <PlanTableCard label={t('integration.flows.table')}>
        <FlowsTable {...table} />
      </PlanTableCard>
    </SectionCard>
  );
}
