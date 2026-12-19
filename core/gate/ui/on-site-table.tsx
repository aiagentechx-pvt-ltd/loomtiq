import { useRef, useState } from 'react';
import type { GateVisit, WaitingStatus } from '@loomtiq/contracts';
import { formatMoney, type Money } from '@loomtiq/money';
import {
  branchPlainDate,
  Button,
  EmptyState,
  formatHoursMinutes,
  newCommandId,
  StatusChip,
  type ChipTone,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { GateApi } from './gate-api';

const DISPLAY_LOCALE = 'en';
const SECONDS_PER_MINUTE = 60;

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

/** Whether a gate-in happened on the branch's calendar day of `now`. */
export function isGateInToday(gateInAt: string, now: Date, timeZone: string): boolean {
  return branchPlainDate(gateInAt, timeZone) === branchPlainDate(now, timeZone);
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
  /** The chosen vehicle's visit id, marked in the table. */
  selectedVisitId: string | null;
  onSelect: (visitId: string) => void;
  onChanged: () => void;
}

function GateOutButton({
  api,
  visit,
  onChanged,
}: {
  api: GateApi;
  visit: GateVisit;
  onChanged: () => void;
}) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [busy, setBusy] = useState(false);
  const commandId = useRef(newCommandId());

  async function send() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await api.recordGateOut({
        commandId: commandId.current,
        businessDate: branchPlainDate(new Date(), timeZone),
        gateVisitId: visit.id,
      });
      if (result.ok) {
        commandId.current = newCommandId();
        onChanged();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button busy={busy} disabled={busy} onClick={() => void send()}>
      {t('gate.out.submit')}
    </Button>
  );
}

function OnSiteRow({
  api,
  visit,
  status,
  now,
  canRecordGateOut,
  isSelected,
  onSelect,
  onChanged,
}: {
  api: GateApi;
  visit: GateVisit;
  status: WaitingStatus | undefined;
  now: Date;
  canRecordGateOut: boolean;
  isSelected: boolean;
  onSelect: (visitId: string) => void;
  onChanged: () => void;
}) {
  const t = useMessages();
  const clock = useBranchClock();
  const inAt = isGateInToday(visit.gateInAt, now, clock.timeZone)
    ? clock.formatTime(visit.gateInAt)
    : clock.formatDateTime(visit.gateInAt);
  return (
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
        <PhaseChip phase={status?.phase} />
        <div className="lq-section-note">
          <WaitingCell status={status} />
        </div>
      </td>
      <td>
        <StatusChip tone="neutral">{t('gate.gin.notConnected')}</StatusChip>
      </td>
      <td>
        {canRecordGateOut ? <GateOutButton api={api} visit={visit} onChanged={onChanged} /> : null}
      </td>
    </tr>
  );
}

/** Vehicles on site: vehicle (a button that selects the row), receipts, In at, status with waiting figures, GIN, Gate out. */
export function OnSiteTable({
  api,
  visits,
  waitingByReceipt,
  canRecordGateOut,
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
            isSelected={visit.id === selectedVisitId}
            onSelect={onSelect}
            onChanged={onChanged}
          />
        ))}
      </tbody>
    </table>
  );
}
