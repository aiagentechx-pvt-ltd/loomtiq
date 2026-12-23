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
      <Button primary busy={isBusy} onClick={onConfirm}>
        {t('shipping.gateOut.confirm')}
      </Button>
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
          { key: 'vehicle', label: t('shipping.form.vehicle'), value: sheet.vehicleRef },
          { key: 'driver', label: t('shipping.form.driver'), value: sheet.driverName },
          { key: 'seal', label: t('shipping.form.seal'), value: textOrDash(sheet.sealRef) },
          { key: 'units', label: t('shipping.column.units'), value: String(sheet.unitCount) },
          { key: 'lines', label: t('shipping.gateOut.lines'), value: String(sheet.lines.length) },
        ]}
      />
      <GateAction {...props} />
    </SectionCard>
  );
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
      <ScanField
        key={gate.focusKey}
        labelKey="shipping.gateOut.scan"
        hintKey="shipping.gateOut.hint"
        disabled={gate.isLocked}
        onScan={(code) => void gate.scan(code)}
        onPendingText={gate.setPendingText}
      />
      {scanned.kind === 'missing' ? (
        <InlineAlert tone="error" title={t('shipping.gateOut.noMatch')} />
      ) : null}
      {scanned.kind === 'lookupFailed' ? (
        <InlineAlert
          tone="error"
          title={t('shipping.gateOut.lookupFailed', { code: scanned.code })}
          action={{
            label: t('shipping.gateOut.retry'),
            button: true,
            onClick: () => void gate.scan(scanned.code),
          }}
        />
      ) : null}
      {scanned.kind === 'found' ? (
        <DispatchCard
          sheet={scanned.sheet}
          shippedAt={gate.shippedAt}
          isBusy={gate.isBusy}
          onConfirm={() => void gate.confirm()}
        />
      ) : null}
      {gate.failure === null ? null : (
        <InlineAlert
          tone="error"
          title={gate.failure}
          action={
            gate.canRetry
              ? {
                  label: t('shipping.gateOut.retry'),
                  button: true,
                  onClick: () => void gate.confirm(),
                }
              : undefined
          }
        />
      )}
      <p className="lq-field-hint">{t('shipping.gateOut.footnote')}</p>
    </PageFrame>
  );
}
