import { useEffect, useRef } from 'react';
import type { DispatchSheet } from '@loomtiq/contracts';
import {
  Button,
  FactList,
  InlineAlert,
  ScanField,
  SectionCard,
  StatusChip,
  textOrDash,
} from '@loomtiq/ui/form';
import { PageFrame, useBranchClock, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { statusLooks } from './dispatch-table';
import { useGateOut, type GateOutApi } from './use-gate-out';

const gateOutCrumbs: Crumb[] = [
  { labelKey: 'nav.purchasing' },
  { labelKey: 'shipping.gateOut.title' },
];

export interface GateOutScreenProps {
  api: GateOutApi;
}

interface DispatchCardProps {
  sheet: DispatchSheet;
  /** The instant the guard just recorded; null until then. */
  shippedAt: string | null;
  isBusy: boolean;
  onConfirm: () => void;
}

/** What the system itself has checked about the scan; the vehicle is checked by eye. */
function VerifiedBanner({ sheet }: { sheet: DispatchSheet }) {
  const t = useMessages();
  return (
    <InlineAlert
      tone="success"
      title={t('shipping.gateOut.verified', { number: sheet.passNumber })}
      description={t('shipping.gateOut.verifiedLoad', {
        customer: sheet.customerName,
        vehicle: sheet.vehicleRef,
        count: String(sheet.unitCount),
      })}
      end={
        <span style={{ display: 'inline-flex', gap: 8 }}>
          <StatusChip tone="success">{t('shipping.gateOut.check.matched')}</StatusChip>
          <StatusChip tone="success">{t('shipping.gateOut.check.open')}</StatusChip>
        </span>
      }
    />
  );
}

/** What the guard may do with the scanned pass: confirm it, or read why it cannot go through. */
function GateAction({ sheet, shippedAt, isBusy, onConfirm }: DispatchCardProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const goneAt = shippedAt ?? sheet.shipped?.at ?? null;
  if (sheet.status === 'cancelled') {
    return <InlineAlert tone="error" title={t('shipping.gateOut.cancelled')} />;
  }
  if (goneAt === null) {
    return (
      <div className="lq-row-actions">
        <Button primary busy={isBusy} onClick={onConfirm}>
          {t('shipping.gateOut.confirm')}
        </Button>
      </div>
    );
  }
  return (
    <InlineAlert
      tone={shippedAt === null ? 'warning' : 'success'}
      title={t(
        shippedAt === null ? 'shipping.gateOut.alreadyThrough' : 'shipping.sheet.shippedAt',
        {
          at: clock.formatDateTime(goneAt),
        },
      )}
    />
  );
}

/** A dispatch recorded just now still reads `ready` in the sheet, so the instant decides. */
function lookOf(sheet: DispatchSheet, goneAt: string | null) {
  if (sheet.status === 'cancelled') {
    return statusLooks.cancelled;
  }
  return goneAt === null ? statusLooks.ready : statusLooks.shipped;
}

/** The scanned dispatch, with what the guard checks the vehicle against. */
function DispatchCard(props: DispatchCardProps) {
  const { sheet, shippedAt } = props;
  const t = useMessages();
  const goneAt = shippedAt ?? sheet.shipped?.at ?? null;
  const isCancelled = sheet.status === 'cancelled';
  const look = lookOf(sheet, goneAt);
  return (
    <SectionCard
      title={t('shipping.gateOut.card', { number: sheet.number })}
      headerEnd={
        <StatusChip tone={look.tone} dot>
          {t(look.wordKey)}
        </StatusChip>
      }
    >
      {goneAt === null && !isCancelled ? <VerifiedBanner sheet={sheet} /> : null}
      <FactList
        entries={[
          { key: 'pass', label: t('shipping.gateOut.passNumber'), value: sheet.passNumber },
          { key: 'customer', label: t('shipping.column.customer'), value: sheet.customerName },
          {
            key: 'destination',
            label: t('shipping.form.destination'),
            value: textOrDash(sheet.destination),
          },
          { key: 'vehicle', label: t('shipping.form.vehicle'), value: sheet.vehicleRef },
          { key: 'driver', label: t('shipping.form.driver'), value: sheet.driverName },
          { key: 'seal', label: t('shipping.form.seal'), value: textOrDash(sheet.sealRef) },
          {
            key: 'deliveryNote',
            label: t('shipping.form.deliveryNote'),
            value: textOrDash(sheet.deliveryNoteRef),
          },
          { key: 'units', label: t('shipping.column.units'), value: String(sheet.unitCount) },
          { key: 'lines', label: t('shipping.gateOut.lines'), value: String(sheet.lines.length) },
        ]}
      />
      <GateAction {...props} />
    </SectionCard>
  );
}

interface ProblemAlertProps {
  words: string;
  /** Grows when the same problem happens again, so that it is told again. */
  sequence?: number;
  onRetry?: () => void;
}

/** Confirm sits below the card, so this alert may be out of view: it scrolls to itself, and leaves the focus where the guard works. */
function ProblemAlert({ words, sequence = 0, onRetry }: ProblemAlertProps) {
  const t = useMessages();
  const alertBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    alertBox.current?.scrollIntoView({ block: 'nearest' });
  }, [sequence]);
  return (
    <div ref={alertBox}>
      <InlineAlert
        tone="error"
        // A screen reader speaks the alert again only when its words are added anew.
        title={<span key={sequence}>{words}</span>}
        action={
          onRetry === undefined
            ? undefined
            : { label: t('shipping.gateOut.retry'), button: true, onClick: onRetry }
        }
      />
    </div>
  );
}

/** What went wrong with the last scan or gate-out; nothing while all is well. */
function GateProblem({ gate }: { gate: ReturnType<typeof useGateOut> }) {
  const t = useMessages();
  const { scanned, failure } = gate;
  if (failure !== null) {
    return (
      <ProblemAlert
        words={failure.words}
        sequence={failure.sequence}
        onRetry={gate.canRetry ? () => void gate.confirm() : undefined}
      />
    );
  }
  if (scanned.kind === 'missing') {
    return <ProblemAlert words={t('shipping.gateOut.noMatch')} />;
  }
  if (scanned.kind === 'lookupFailed') {
    return (
      <ProblemAlert
        words={t('shipping.gateOut.lookupFailed', { code: scanned.code })}
        onRetry={() => void gate.retryLookup(scanned.code)}
      />
    );
  }
  return null;
}

/** The guard scans the outbound pass (or types its number), checks the vehicle and records gate-out. */
export function GateOutScreen({ api }: GateOutScreenProps) {
  const t = useMessages();
  const gate = useGateOut(api);
  const { scanned } = gate;
  return (
    <PageFrame
      crumbs={gateOutCrumbs}
      titleKey="shipping.gateOut.title"
      subtitle={t('shipping.gateOut.subtitle')}
    >
      <GateProblem gate={gate} />
      <ScanField
        key={gate.focusKey}
        labelKey="shipping.gateOut.scan"
        hintKey="shipping.gateOut.hint"
        disabled={gate.isLocked}
        onScan={(code) => void gate.scan(code)}
        onPendingText={gate.setPendingText}
      />
      {scanned.kind === 'found' ? (
        <DispatchCard
          sheet={scanned.sheet}
          shippedAt={gate.shippedAt}
          isBusy={gate.isBusy}
          onConfirm={() => void gate.confirm()}
        />
      ) : null}
      <p className="lq-field-hint">{t('shipping.gateOut.footnote')}</p>
    </PageFrame>
  );
}
