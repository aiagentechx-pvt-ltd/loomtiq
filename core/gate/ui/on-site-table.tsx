import { useState } from 'react';
import { recordGateOutSchema, type GateVisit, type WaitingStatus } from '@loomtiq/contracts';
import { formatMoney, type Money } from '@loomtiq/money';
import {
  branchPlainDate,
  Button,
  EmptyState,
  durationText,
  formatHoursMinutes,
  HeldCommandNotice,
  StatusChip,
  useHeldCommand,
  useIntentCommandId,
  type ChipTone,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { AssignDockAction } from './assign-dock-action';
import type { GateApi } from './gate-api';
import { isBranchToday } from './is-branch-today';

const DISPLAY_LOCALE = 'en';
const SECONDS_PER_MINUTE = 60;
const COLUMN_COUNT = 6;

const phaseTone = {
  waiting: 'warning',
  unloading: 'info',
  unloaded: 'success',
} as const satisfies Record<WaitingStatus['phase'], ChipTone>;

const phaseWord = {
  waiting: 'gate.phase.waiting',
  unloading: 'gate.phase.unloading',
  unloaded: 'gate.phase.unloaded',
} as const satisfies Record<WaitingStatus['phase'], MessageKey>;

function money(value: Money): string {
  return formatMoney(value, DISPLAY_LOCALE);
}

function freeTimeLine(
  t: (key: MessageKey, values?: Record<string, string | number>) => string,
  status: WaitingStatus,
): string {
  if (status.terms === null) {
    return t('gate.waiting.noTerms');
  }
  const freeSeconds = status.terms.freeMinutes * SECONDS_PER_MINUTE;
  const remaining = freeSeconds - status.waitingSeconds;
  if (remaining >= 0) {
    return t('gate.waiting.freeLeft', {
      time: formatHoursMinutes(remaining),
    });
  }
  return t('gate.waiting.freeOver', {
    time: formatHoursMinutes(-remaining),
  });
}

function WaitingCell({ status }: { status: WaitingStatus | undefined }) {
  const t = useMessages();
  if (!status) {
    return <span>{t('gate.waiting.noTerms')}</span>;
  }
  if (status.terms === null || status.amount === null) {
    return (
      <div>
        <div>{formatHoursMinutes(status.waitingSeconds)}</div>
        <div>{t('gate.waiting.noTerms')}</div>
      </div>
    );
  }
  return (
    <div>
      <div>{formatHoursMinutes(status.waitingSeconds)}</div>
      <div>{freeTimeLine(t, status)}</div>
      <div>{money(status.amount)}</div>
    </div>
  );
}

function PhaseChip({ phase }: { phase: WaitingStatus['phase'] | undefined }) {
  const t = useMessages();
  if (!phase) {
    return <StatusChip tone="neutral">{t('gate.phase.waiting')}</StatusChip>;
  }
  return (
    <StatusChip tone={phaseTone[phase]} dot>
      {t(phaseWord[phase])}
    </StatusChip>
  );
}

function receiptNumbers(visit: GateVisit): string {
  return visit.expectedReceipts.map((receipt) => receipt.number).join(', ');
}

function statusOf(
  visit: GateVisit,
  byReceipt: ReadonlyMap<string, WaitingStatus>,
): WaitingStatus | undefined {
  for (const receipt of visit.expectedReceipts) {
    const found = byReceipt.get(receipt.id);
    if (found) return found;
  }
  return undefined;
}

export interface OnSiteTableProps {
  api: GateApi;
  visits: readonly GateVisit[];
  waitingByReceipt: ReadonlyMap<string, WaitingStatus>;
  canRecordGateOut: boolean;
  /** The branch has dock doors, so the status says where a vehicle is. */
  hasDoors: boolean;
  /** Opens the choice of a door; without it the doors are only shown. */
  onAssignDoor?: (visit: GateVisit) => void;
  /** The chosen vehicle's visit id, marked in the table. */
  selectedVisitId: string | null;
  onSelect: (visitId: string) => void;
  onChanged: () => void;
}

interface GateOutOptions {
  api: GateApi;
  gateVisitId: string;
  /** A person who may not record it is offered no kept gate-out, as they could neither send nor drop it. */
  canRecord: boolean;
  onChanged: () => void;
}

/** One vehicle's gate-out. While its result is not known, the next press sends the same command. */
function useGateOut({ api, gateVisitId, canRecord, onChanged }: GateOutOptions) {
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand(
    canRecord ? { place: `gate.gateOut:${gateVisitId}`, schema: recordGateOutSchema } : undefined,
  );
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function record() {
    if (isBusy) return;
    const command = held ?? {
      commandId: ids.commandIdFor(gateVisitId),
      businessDate: branchPlainDate(new Date(), timeZone),
      gateVisitId,
    };
    setFailure(null);
    setIsBusy(true);
    try {
      const result = await send(command, (sent) => api.recordGateOut(sent));
      ids.finish();
      if (result.ok) {
        onChanged();
      } else {
        setFailure(result.failure.message);
      }
    } catch (error) {
      setFailure(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  function drop() {
    dropOffer();
    setFailure(null);
  }

  return { failure, isBusy, offer, record, drop };
}

type GateOut = ReturnType<typeof useGateOut>;

function GateOutCell({ failure, isBusy, record }: GateOut) {
  const t = useMessages();
  return (
    <>
      <Button busy={isBusy} disabled={isBusy} onClick={() => void record()}>
        {t('gate.out.submit')}
      </Button>
      {failure === null ? null : (
        <p className="lq-field-error" role="alert">
          {failure}
        </p>
      )}
    </>
  );
}

/** The offer to send a lost gate-out again, below its vehicle: the last column is too narrow for it. */
function GateOutOfferRow({ gateOut, vehicleRef }: { gateOut: GateOut; vehicleRef: string }) {
  const t = useMessages();
  if (gateOut.offer === null) {
    return null;
  }
  return (
    <tr>
      <td colSpan={COLUMN_COUNT}>
        <HeldCommandNotice
          offer={gateOut.offer}
          subject={vehicleRef}
          note={t('gate.resendNote')}
          isBusy={gateOut.isBusy}
          onSendAgain={() => void gateOut.record()}
          onDrop={gateOut.drop}
        />
      </td>
    </tr>
  );
}

/** Where the vehicle is, its waiting figure, and the time it was held before it was let in. */
function VisitStatus(props: {
  status: WaitingStatus | undefined;
  visit: Pick<GateVisit, 'dockDoor' | 'stop'>;
  hasDoors: boolean;
}) {
  const { status, visit, hasDoors } = props;
  const { dockDoor, stop } = visit;
  const t = useMessages();
  const isWaitingForDoor = hasDoors && !dockDoor;
  const isWaiting = status === undefined || status.phase === 'waiting';
  return (
    <>
      {isWaitingForDoor ? <StatusChip tone="warning">{t('gate.dock.waiting')}</StatusChip> : null}
      {/* "Waiting for a door" already says that the vehicle waits. */}
      {isWaitingForDoor && isWaiting ? null : <PhaseChip phase={status?.phase} />}
      {dockDoor ? <div>{t('gate.dock.at', { code: dockDoor.code })}</div> : null}
      <div className="lq-section-note">
        <WaitingCell status={status} />
        {stop ? (
          <div>{t('gate.stop.heldFor', { time: durationText(t, stop.heldSeconds) })}</div>
        ) : null}
      </div>
    </>
  );
}

interface OnSiteRowProps {
  api: GateApi;
  visit: GateVisit;
  status: WaitingStatus | undefined;
  now: Date;
  canRecordGateOut: boolean;
  hasDoors: boolean;
  onAssignDoor: ((visit: GateVisit) => void) | undefined;
  isSelected: boolean;
  onSelect: (visitId: string) => void;
  onChanged: () => void;
}

function OnSiteRow({
  api,
  visit,
  status,
  now,
  canRecordGateOut,
  hasDoors,
  onAssignDoor,
  isSelected,
  onSelect,
  onChanged,
}: OnSiteRowProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const gateOut = useGateOut({
    api,
    gateVisitId: visit.id,
    canRecord: canRecordGateOut,
    onChanged,
  });
  const inAt = isBranchToday(visit.gateInAt, now, clock.timeZone)
    ? clock.formatTime(visit.gateInAt)
    : clock.formatDateTime(visit.gateInAt);
  return (
    <>
      <tr>
        <td>
          <Button kind="link" aria-current={isSelected} onClick={() => onSelect(visit.id)}>
            {visit.vehicleRef}
          </Button>
        </td>
        <td>{receiptNumbers(visit)}</td>
        <td>
          <time dateTime={visit.gateInAt}>{inAt}</time>
        </td>
        <td>
          <VisitStatus status={status} visit={visit} hasDoors={hasDoors} />
          {onAssignDoor ? <AssignDockAction visit={visit} onAssign={onAssignDoor} /> : null}
        </td>
        <td>
          {/* Text and not a chip: it wraps, which leaves Gate out in view beside the dock. */}
          <span className="lq-section-note">{t('gate.gin.notConnected')}</span>
        </td>
        <td>{canRecordGateOut ? <GateOutCell {...gateOut} /> : null}</td>
      </tr>
      {canRecordGateOut ? (
        <GateOutOfferRow gateOut={gateOut} vehicleRef={visit.vehicleRef} />
      ) : null}
    </>
  );
}

/** Vehicles on site: vehicle (a button that selects the row), receipts, In at, status with waiting figures and the dock, GIN, Gate out. */
export function OnSiteTable({
  api,
  visits,
  waitingByReceipt,
  canRecordGateOut,
  hasDoors,
  onAssignDoor,
  selectedVisitId,
  onSelect,
  onChanged,
}: OnSiteTableProps) {
  const t = useMessages();
  const now = new Date();

  if (visits.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="gate.onSite.empty" />;
  }

  return (
    <table className="lq-plan-table" aria-label={t('gate.onSite.title')}>
      <thead>
        <tr>
          <th scope="col">{t('gate.column.vehicle')}</th>
          <th scope="col">{t('gate.column.expectedReceipt')}</th>
          <th scope="col">{t('gate.column.inAt')}</th>
          <th scope="col">{t('gate.column.status')}</th>
          <th scope="col">{t('gate.column.gin')}</th>
          <th scope="col">
            <span className="lq-sr-only">{t('gate.column.actions')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {visits.map((visit) => (
          <OnSiteRow
            key={visit.id}
            api={api}
            visit={visit}
            status={statusOf(visit, waitingByReceipt)}
            now={now}
            canRecordGateOut={canRecordGateOut}
            hasDoors={hasDoors}
            onAssignDoor={onAssignDoor}
            isSelected={visit.id === selectedVisitId}
            onSelect={onSelect}
            onChanged={onChanged}
          />
        ))}
      </tbody>
    </table>
  );
}
