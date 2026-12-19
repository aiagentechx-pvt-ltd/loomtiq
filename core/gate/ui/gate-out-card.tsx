import type { GateVisit } from '@loomtiq/contracts';
import { FactList, quantityText, SectionCard, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/**
 * The gate-out figures of the chosen vehicle. Only the gross weight is stored today; tare, net
 * received and invoice net stay unset, so no tolerance alert is drawn.
 */
export function GateOutCard({
  visit,
  inset,
}: {
  visit: GateVisit | undefined;
  /** Drawn inside the on-site card instead of as a card of its own. */
  inset: boolean;
}) {
  const t = useMessages();
  const variant = inset ? 'inset' : 'card';
  if (visit === undefined) {
    return (
      <SectionCard title={t('gate.out.title')} variant={variant}>
        <p className="lq-section-note">{t('gate.out.selectHint')}</p>
      </SectionCard>
    );
  }
  const grossWeight = visit.details?.grossWeight ?? null;
  return (
    <SectionCard
      title={t('gate.out.titleVehicle', { vehicle: visit.vehicleRef })}
      variant={variant}
    >
      <Stack gap="small">
        <FactList
          entries={[
            {
              key: 'grossIn',
              label: t('gate.out.grossIn'),
              value: grossWeight === null ? null : quantityText(grossWeight),
            },
            { key: 'tareOut', label: t('gate.out.tareOut'), value: null },
            { key: 'netReceived', label: t('gate.out.netReceived'), value: null },
            { key: 'invoiceNet', label: t('gate.out.invoiceNet'), value: null },
          ]}
        />
        <p className="lq-section-note">{t('gate.out.tareNotRecorded')}</p>
        <p className="lq-section-note">{t('gate.out.footnote')}</p>
      </Stack>
    </SectionCard>
  );
}
