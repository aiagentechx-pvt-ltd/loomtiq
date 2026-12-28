import { useState } from 'react';
import {
  turnHeldVehicleAwaySchema,
  type GateStop,
  type GateStopReason,
  type TurnHeldVehicleAwayInput,
} from '@loomtiq/contracts';
import {
  Button,
  durationText,
  EmptyState,
  ErrorState,
  FormDialog,
  InlineAlert,
  LoadingState,
  LockedFields,
  PlanTableCard,
  SectionCard,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { fieldErrorsOf } from './field-errors';
import type { GateApi } from './gate-api';
import {
  emptyStopReason,
  StopReasonFields,
  stopReasonLabel,
  stopReasonErrors,
  stopReasonPayload,
} from './stop-reason-fields';
import type { HeldStopsState } from './use-held-stops';
import { useStopCommand } from './use-stop-command';

export interface HeldVehiclesProps {
  api: GateApi;
  state: HeldStopsState;
  stopReasons: readonly GateStopReason[];
  canTurnAway: boolean;
  /** Starts the gate-in of a held vehicle. Without it the rows have no Let in. */
  onLetIn?: (stop: GateStop) => void;
  /** Another gate-in holds the form, so no vehicle can be let in yet. */
  isLetInOff: boolean;
  onChanged: () => void;
  onRetry: () => void;
}

function TurnAwayDialog(props: {
  api: GateApi;
  stop: GateStop;
  reasons: readonly GateStopReason[];
  onChanged: () => void;
  onClose: () => void;
}) {
  const { api, stop, reasons, onChanged, onClose } = props;
  const t = useMessages();
  const [reason, setReason] = useState(emptyStopReason);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const sending = useStopCommand<TurnHeldVehicleAwayInput>({
    post: (command) => api.turnHeldVehicleAway(command),
    onSaved: () => {
      onClose();
      onChanged();
    },
    onRefused: onChanged,
  });

  function confirm() {
    if (sending.held) {
      void sending.submit(sending.held);
      return;
    }
    sending.clearFailure();
    const body = { gateStopId: stop.id, ...stopReasonPayload(reason) };
    const parsed = turnHeldVehicleAwaySchema.safeParse({ ...sending.envelopeFor(body), ...body });
    const found = {
      ...(parsed.success ? {} : fieldErrorsOf(parsed.error)),
      ...stopReasonErrors(t, reason, reasons),
    };
    setErrors(found);
    if (parsed.success && Object.keys(found).length === 0) void sending.submit(parsed.data);
  }

  return (
    <FormDialog
      open
      title={t('gate.stop.turnAwayVehicle', { vehicle: stop.vehicleRef })}
      confirmLabel={t('gate.stop.turnAway')}
      confirmDanger
      busy={sending.isBusy}
      onConfirm={confirm}
      onCancel={() => {
        if (sending.isBusy) return;
        onClose();
        // The last press may have been saved although its answer was lost.
        if (sending.held) onChanged();
      }}
    >
      {sending.failure ? <InlineAlert tone="error" title={sending.failure.message} /> : null}
      <LockedFields isLocked={sending.isLocked}>
        <StopReasonFields reasons={reasons} draft={reason} errors={errors} onChange={setReason} />
      </LockedFields>
    </FormDialog>
  );
}

function HeldRow(props: {
  stop: GateStop;
  reasonLabel: string;
  onLetIn: (() => void) | undefined;
  isLetInOff: boolean;
  onTurnAway: (() => void) | undefined;
}) {
  const { stop } = props;
  const t = useMessages();
  return (
    <tr>
      <td>{stop.vehicleRef}</td>
      <td>
        {stop.expectedReceipts
          .map((receipt) => receipt.number ?? t('gate.stop.receiptHidden'))
          .join(', ')}
      </td>
      <td>
        {props.reasonLabel}
        {stop.note ? <div className="lq-section-note">{stop.note}</div> : null}
      </td>
      <td>{stop.stoppedBy.name}</td>
      <td>{durationText(t, stop.heldSeconds)}</td>
      <td>
        <div className="lq-row-actions">
          {props.onLetIn ? (
            <Button
              size="small"
              aria-label={t('gate.stop.letIn.vehicle', { vehicle: stop.vehicleRef })}
              disabled={props.isLetInOff}
              onClick={props.onLetIn}
            >
              {t('gate.stop.letIn.action')}
            </Button>
          ) : null}
          {props.onTurnAway ? (
            <Button
              danger
              size="small"
              aria-label={t('gate.stop.turnAwayVehicle', { vehicle: stop.vehicleRef })}
              onClick={props.onTurnAway}
            >
              {t('gate.stop.turnAway')}
            </Button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function HeldTable(props: {
  stops: readonly GateStop[];
  reasons: readonly GateStopReason[];
  onLetIn: ((stop: GateStop) => void) | undefined;
  isLetInOff: boolean;
  onTurnAway: ((stop: GateStop) => void) | undefined;
}) {
  const { stops, reasons, onLetIn, onTurnAway } = props;
  const t = useMessages();
  if (stops.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="gate.stop.none" />;
  }
  return (
    <table className="lq-plan-table" aria-label={t('gate.stop.title')}>
      <thead>
        <tr>
          <th scope="col">{t('gate.column.vehicle')}</th>
          <th scope="col">{t('gate.column.expectedReceipt')}</th>
          <th scope="col">{t('gate.stop.reason')}</th>
          <th scope="col">{t('gate.stop.heldBy')}</th>
          <th scope="col">{t('gate.stop.timeHeld')}</th>
          <th scope="col">
            <span className="lq-sr-only">{t('gate.column.actions')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {stops.map((stop) => (
          <HeldRow
            key={stop.id}
            stop={stop}
            reasonLabel={stopReasonLabel(reasons, stop.reasonCode)}
            isLetInOff={props.isLetInOff}
            onLetIn={onLetIn ? () => onLetIn(stop) : undefined}
            onTurnAway={onTurnAway ? () => onTurnAway(stop) : undefined}
          />
        ))}
      </tbody>
    </table>
  );
}

/** The vehicles held at the gate with the time held, and Turn away for the person in charge. */
export function HeldVehicles(props: HeldVehiclesProps) {
  const { state, stopReasons, canTurnAway } = props;
  const t = useMessages();
  const [turningAway, setTurningAway] = useState<GateStop | null>(null);
  const count =
    state.kind === 'ready'
      ? t(state.held.total === 1 ? 'gate.onSite.countOne' : 'gate.onSite.count', {
          count: state.held.total,
        })
      : null;
  return (
    <SectionCard title={t('gate.stop.title')} headerEnd={count}>
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="gate.stop.loadFailed" onRetry={props.onRetry} />
      ) : null}
      {state.kind === 'ready' ? (
        <PlanTableCard label={t('gate.stop.table')}>
          <HeldTable
            stops={state.held.rows}
            reasons={stopReasons}
            onLetIn={props.onLetIn}
            isLetInOff={props.isLetInOff}
            onTurnAway={canTurnAway && stopReasons.length > 0 ? setTurningAway : undefined}
          />
        </PlanTableCard>
      ) : null}
      {props.onLetIn && props.isLetInOff ? (
        <p className="lq-section-note">{t('gate.stop.letIn.wait')}</p>
      ) : null}
      {turningAway ? (
        <TurnAwayDialog
          api={props.api}
          stop={turningAway}
          reasons={stopReasons}
          onChanged={props.onChanged}
          onClose={() => setTurningAway(null)}
        />
      ) : null}
    </SectionCard>
  );
}
