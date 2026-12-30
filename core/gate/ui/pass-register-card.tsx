import type { GatePassRegisterRow } from '@loomtiq/contracts';
import { Button, FactList, SectionCard, textOrDash } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { PassStateChip } from './pass-register-table';

export interface PassRegisterCardProps {
  row: GatePassRegisterRow;
  /** Left out when the person may not open the document of this pass. */
  onOpenDocument?: () => void;
}

function PassDocument({ row, onOpenDocument }: PassRegisterCardProps) {
  const number = textOrDash(row.document.number);
  return onOpenDocument ? (
    <button type="button" className="lq-code-link" onClick={onOpenDocument}>
      {number}
    </button>
  ) : (
    <span>{number}</span>
  );
}

function PassFacts({ row, onOpenDocument }: PassRegisterCardProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const documentKey =
    row.direction === 'inbound'
      ? 'gate.register.card.expectedReceipt'
      : 'gate.register.card.dispatch';
  const instantOrDash = (instant: string | null) =>
    textOrDash(instant === null ? null : clock.formatDateTime(instant));
  return (
    <FactList
      entries={[
        { key: 'vehicle', label: t('gate.register.column.vehicle'), value: row.vehicleRef },
        { key: 'driver', label: t('gate.register.card.driver'), value: row.driverName },
        { key: 'seal', label: t('gate.register.card.seal'), value: textOrDash(row.sealRef) },
        {
          key: 'document',
          label: t(documentKey),
          value: <PassDocument row={row} onOpenDocument={onOpenDocument} />,
        },
        { key: 'paper', label: t('gate.register.card.paper'), value: textOrDash(row.paperRef) },
        {
          key: 'issuedAt',
          label: t('gate.register.card.issuedAt'),
          value: clock.formatDateTime(row.issuedAt),
        },
        // An outbound vehicle has no visit, so its gate-in is never known.
        row.direction === 'inbound' && {
          key: 'gateInAt',
          label: t('gate.register.card.gateInAt'),
          value: instantOrDash(row.gateInAt),
        },
        {
          key: 'gateOutAt',
          label: t('gate.register.card.gateOutAt'),
          value: instantOrDash(row.gateOutAt),
        },
      ]}
    />
  );
}

/** The selected gate pass beside the register. */
export function PassRegisterCard({ row, onOpenDocument }: PassRegisterCardProps) {
  const t = useMessages();
  return (
    <SectionCard
      title={t('gate.register.card.title', { number: row.number, party: row.partyName })}
      headerEnd={<PassStateChip state={row.state} />}
    >
      <PassFacts row={row} onOpenDocument={onOpenDocument} />
      {/* The page of the document prints the pass. A cancelled pass must not look valid on paper. */}
      {onOpenDocument && row.state !== 'cancelled' ? (
        <Button onClick={onOpenDocument}>{t('gate.register.card.print')}</Button>
      ) : null}
    </SectionCard>
  );
}
