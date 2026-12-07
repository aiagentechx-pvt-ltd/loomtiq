import { useEffect, useState } from 'react';
import type { WaitingCharge, WaitingStatus } from '@loomtiq/contracts';
import { formatMoney, type Money } from '@loomtiq/money';
import { FormSection, InlineAlert, ReadOnlyField } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { PurchasingReceivingApi } from './purchasing-read-api';

const DISPLAY_LOCALE = 'en';
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

type WaitingFigures =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'failed' }
  | { kind: 'status'; status: WaitingStatus }
  | { kind: 'charge'; charge: WaitingCharge };

function formatHoursMinutes(totalSeconds: number): string {
  const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  return [hours, totalMinutes % MINUTES_PER_HOUR]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

function money(value: Money): string {
  return formatMoney(value, DISPLAY_LOCALE);
}

async function readFigures(args: {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  confirmedReceiptId: string | null;
}): Promise<WaitingFigures> {
  if (args.confirmedReceiptId !== null) {
    const receipt = await args.api.goodsReceipt(args.confirmedReceiptId);
    return receipt?.waitingCharge
      ? { kind: 'charge', charge: receipt.waitingCharge }
      : { kind: 'none' };
  }
  const page = await args.api.waitingStatus([args.expectedReceiptId]);
  const status = page.rows.find((row) => row.expectedReceiptId === args.expectedReceiptId);
  return status ? { kind: 'status', status } : { kind: 'none' };
}

/**
 * The waiting figures of this delivery's gate visit: the status while the receipt is open, the
 * recorded charge once it is confirmed. A failed read is a state to show, never a blocker.
 */
function useWaitingFigures(args: {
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
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  confirmedReceiptId: string | null;
}

/** How long the vehicle waited, the free time and the charge. No visit, no panel. */
export function WaitingPanel(props: WaitingPanelProps) {
  const t = useMessages();
  const figures = useWaitingFigures(props);
  if (figures.kind === 'loading' || figures.kind === 'none') return null;
  return (
    <FormSection titleKey="purchasing.waiting.title">
      {figures.kind === 'failed' ? (
        <InlineAlert tone="error" title={t('purchasing.waiting.failed')} />
      ) : null}
      {figures.kind === 'status' ? <StatusFigures status={figures.status} /> : null}
      {figures.kind === 'charge' ? <ChargeFigures charge={figures.charge} /> : null}
    </FormSection>
  );
}
