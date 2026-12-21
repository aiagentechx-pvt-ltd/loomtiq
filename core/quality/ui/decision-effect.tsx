import type { WorklistRow } from '@loomtiq/contracts';
import {
  quantityText,
  SectionCard,
  StackedMeter,
  StatusChip,
  StatusRows,
  type StackedMeterSegment,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { DecidableChoice } from './disposition-options';
import { afterDecisionRows } from './decision-effect-rows';

/** The meter shows the whole lot, so the chosen outcome fills it. */
const WHOLE_LOT_PERCENT = 100;

/** What release and reject each do to the lot's stock, shown before the inspector decides. */
export function DecisionEffect({ row, choice }: { row: WorklistRow; choice: DecidableChoice }) {
  const t = useMessages();
  const quantity = quantityText(row.lot.quantity);
  const segment: StackedMeterSegment =
    choice === 'release'
      ? {
          tone: 'teal',
          label: t('quality.effect.meter.release', { quantity }),
          percent: WHOLE_LOT_PERCENT,
        }
      : {
          tone: 'rose',
          label: t('quality.effect.meter.reject', { quantity }),
          percent: WHOLE_LOT_PERCENT,
        };
  return (
    <SectionCard title={t('quality.effect.heading')}>
      <StackedMeter segments={[segment]} legend />
      <p>{t('quality.effect.release', { quantity })}</p>
      <p>{t('quality.effect.reject', { quantity })}</p>
      <p className="lq-field-hint">{t('quality.effect.stockNote')}</p>
      <SectionCard variant="inset" title={t('quality.effect.approvals')}>
        <p>{t('quality.effect.approvals.none')}</p>
      </SectionCard>
      <SectionCard variant="inset" title={t('quality.effect.after')}>
        <StatusRows
          rows={afterDecisionRows.map((afterRow) => ({
            key: afterRow.key,
            label: t(afterRow.labelKey),
            chip:
              afterRow.status === 'applies' ? (
                <StatusChip tone="success">{t('quality.effect.after.applies')}</StatusChip>
              ) : (
                <StatusChip tone="neutral">{t('quality.effect.after.notSetUp')}</StatusChip>
              ),
          }))}
        />
      </SectionCard>
    </SectionCard>
  );
}
