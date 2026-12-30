import type { GatePassRegisterRow } from '@loomtiq/contracts';
import { Button, FactList, SectionCard, textOrDash } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { PassStateChip } from './pass-register-table';

/** Where the person can go from a pass. The host answers, because it knows their permissions. */
export interface PassDocumentActions {
  onOpenDocument: () => void;
  onPrint: () => void;
}

export interface PassRegisterCardProps {
  row: GatePassRegisterRow;
  /** Left out when the person may not open the document of this pass. */
  documentActions?: PassDocumentActions;
}

function PassDocument({ row, documentActions }: PassRegisterCardProps) {
  const number = textOrDash(row.document.number);
  return documentActions ? (
    <button type="button" className="lq-code-link" onClick={documentActions.onOpenDocument}>
      {number}
    </button>
  ) : (
    <span>{number}</span>
  );
}

function PassFacts({ row, documentActions }: PassRegisterCardProps) {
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
          value: <PassDocument row={row} documentActions={documentActions} />,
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
export function PassRegisterCard({ row, documentActions }: PassRegisterCardProps) {
  const t = useMessages();
  return (
    <SectionCard
      title={t('gate.register.card.title', { number: row.number, party: row.partyName })}
      headerEnd={<PassStateChip state={row.state} />}
    >
      <PassFacts row={row} documentActions={documentActions} />
      {documentActions ? (
        <Button onClick={documentActions.onPrint}>{t('gate.register.card.print')}</Button>
      ) : null}
    </SectionCard>
  );
}
