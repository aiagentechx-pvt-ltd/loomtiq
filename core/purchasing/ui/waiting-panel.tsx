import { useEffect, useState } from 'react';
import type { HeldStop, WaitingCharge, WaitingStatus } from '@loomtiq/contracts';
import { formatMoney, type Money } from '@loomtiq/money';
import {
  durationText,
  FormSection,
  formatHoursMinutes,
  InlineAlert,
  ReadOnlyField,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { PurchasingReceivingApi } from './purchasing-read-api';

const DISPLAY_LOCALE = 'en';

export type WaitingFigures =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'failed' }
  | { kind: 'status'; status: WaitingStatus }
  | { kind: 'charge'; charge: WaitingCharge; heldStop: HeldStop | null };

function money(value: Money): string {
  return formatMoney(value, DISPLAY_LOCALE);
}

async function readStatus(
  api: PurchasingReceivingApi,
  expectedReceiptId: string,
): Promise<WaitingStatus | undefined> {
  const page = await api.waitingStatus([expectedReceiptId]);
  return page.rows.find((row) => row.expectedReceiptId === expectedReceiptId);
}

async function readFigures(args: {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  confirmedReceiptId: string | null;
}): Promise<WaitingFigures> {
  if (args.confirmedReceiptId !== null) {
    const [receipt, status] = await Promise.all([
      args.api.goodsReceipt(args.confirmedReceiptId),
      // Read only for the time held. The recorded charge stands without it.
      readStatus(args.api, args.expectedReceiptId).catch(() => undefined),
    ]);
    const charge = receipt?.waitingCharge;
    if (!charge) {
      return { kind: 'none' };
    }
    // The status is of the newest visit, which may be a later vehicle than the one charged.
    const isSameVisit = status?.gateVisitId === charge.gateVisitId;
    return { kind: 'charge', charge, heldStop: isSameVisit ? status.heldStop : null };
  }
  const status = await readStatus(args.api, args.expectedReceiptId);
  return status ? { kind: 'status', status } : { kind: 'none' };
}

/**
 * The waiting figures of this delivery's gate visit: the status while the receipt is open, the
 * recorded charge once it is confirmed. A failed read is a state to show, never a blocker.
 */
export function useWaitingFigures(args: {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  /** Set once the receipt is confirmed, when the recorded charge replaces the status. */
  confirmedReceiptId: string | null;
}): WaitingFigures {
  const { api, expectedReceiptId, confirmedReceiptId } = args;
  const [figures, setFigures] = useState<WaitingFigures>({ kind: 'loading' });
  useEffect(() => {
    let stale = false;
    readFigures({ api, expectedReceiptId, confirmedReceiptId }).then(
      (value) => {
        if (!stale) setFigures(value);
      },
      () => {
        if (!stale) setFigures({ kind: 'failed' });
      },
    );
    return () => {
      stale = true;
    };
  }, [api, expectedReceiptId, confirmedReceiptId]);
  return figures;
}

function GateIn({ at }: { at: string }) {
  const t = useMessages();
  const clock = useBranchClock();
  return (
    <p>
      {t('purchasing.waiting.gateIn')} <time dateTime={at}>{clock.formatDateTime(at)}</time>
    </p>
  );
}

/** The time held before the vehicle was let in. It is no part of the waiting time or the charge. */
function HeldLine({ stop }: { stop: HeldStop | null }) {
  const t = useMessages();
  if (stop === null) return null;
  return (
    <p>
      {t('purchasing.waiting.held', {
        time: durationText(t, stop.heldSeconds),
        reason: stop.reasonLabel ?? stop.reasonCode,
      })}
    </p>
  );
}

function StatusFigures({ status }: { status: WaitingStatus }) {
  const t = useMessages();
  const waited = (
    <ReadOnlyField
      labelKey="purchasing.waiting.waited"
      value={formatHoursMinutes(status.waitingSeconds)}
    />
  );
  if (status.terms === null || status.amount === null) {
    return (
      <>
        <GateIn at={status.gateInAt} />
        {waited}
        <p>{t('purchasing.waiting.noTerms')}</p>
      </>
    );
  }
  return (
    <>
      <GateIn at={status.gateInAt} />
      {waited}
      <ReadOnlyField
        labelKey="purchasing.waiting.freeTime"
        value={t('purchasing.waiting.minutes', { count: status.terms.freeMinutes })}
      />
      <ReadOnlyField labelKey="purchasing.waiting.amountSoFar" value={money(status.amount)} />
    </>
  );
}

function ChargeFigures({ charge }: { charge: WaitingCharge }) {
  const t = useMessages();
  return (
    <>
      <GateIn at={charge.gateInAt} />
      <ReadOnlyField
        labelKey="purchasing.waiting.waited"
        value={formatHoursMinutes(charge.waitingSeconds)}
      />
      <ReadOnlyField
        labelKey="purchasing.waiting.freeTime"
        value={t('purchasing.waiting.minutes', { count: charge.freeMinutes })}
      />
      <ReadOnlyField
        labelKey="purchasing.waiting.chargeableTime"
        value={t('purchasing.waiting.minutes', { count: charge.chargeableMinutes })}
      />
      <ReadOnlyField labelKey="purchasing.waiting.recordedAmount" value={money(charge.amount)} />
    </>
  );
}

export interface WaitingPanelProps {
  figures: WaitingFigures;
}

/** How long the vehicle waited, the free time and the charge. No visit, no panel. */
export function WaitingPanel({ figures }: WaitingPanelProps) {
  const t = useMessages();
  if (figures.kind === 'loading' || figures.kind === 'none') return null;
  return (
    <FormSection titleKey="purchasing.waiting.title">
      {figures.kind === 'failed' ? (
        <InlineAlert tone="error" title={t('purchasing.waiting.failed')} />
      ) : null}
      {figures.kind === 'status' ? (
        <>
          <StatusFigures status={figures.status} />
          <HeldLine stop={figures.status.heldStop} />
        </>
      ) : null}
      {figures.kind === 'charge' ? (
        <>
          <ChargeFigures charge={figures.charge} />
          <HeldLine stop={figures.heldStop} />
        </>
      ) : null}
    </FormSection>
  );
}
