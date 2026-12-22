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

export interface DecisionEffectProps {
  row: WorklistRow;
  /** Null until the inspector chooses: the card then shows what each choice does and no meter. */
  choice: DecidableChoice | null;
  /** How many units the decision rejects; only a partial release reads it. */
  rejectedCount: number;
  /** How many units the lot has. */
  unitTotal: number;
}

function wholeLotSegment(
  t: ReturnType<typeof useMessages>,
  { row, choice }: Pick<DecisionEffectProps, 'row' | 'choice'>,
): StackedMeterSegment {
  const quantity = quantityText(row.lot.quantity);
  return choice === 'release'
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
}

/** The units released and the units rejected, in words as well as colour. */
function partialSegments(
  t: ReturnType<typeof useMessages>,
  { rejectedCount, unitTotal }: Pick<DecisionEffectProps, 'rejectedCount' | 'unitTotal'>,
): StackedMeterSegment[] {
  const rejectedPercent = Math.round((rejectedCount * WHOLE_LOT_PERCENT) / unitTotal);
  return [
    {
      tone: 'teal',
      label: t('quality.effect.meter.available', { count: unitTotal - rejectedCount }),
      percent: WHOLE_LOT_PERCENT - rejectedPercent,
    },
    {
      tone: 'rose',
      label: t('quality.effect.meter.blocked', { count: rejectedCount }),
      percent: rejectedPercent,
    },
  ];
}

/** What release and reject each do to the lot's stock, shown before the inspector decides. */
export function DecisionEffect(props: DecisionEffectProps) {
  const t = useMessages();
  const { row, choice, rejectedCount, unitTotal } = props;
  const quantity = quantityText(row.lot.quantity);
  const isPartial = choice === 'partial';
  return (
    <SectionCard title={t('quality.effect.heading')}>
      {choice === null ? null : (
        <StackedMeter
          segments={isPartial ? partialSegments(t, props) : [wholeLotSegment(t, props)]}
          legend
        />
      )}
      {isPartial ? (
        <p>
          {t('quality.effect.partial', {
            released: unitTotal - rejectedCount,
            rejected: rejectedCount,
          })}
        </p>
      ) : (
        <>
          <p>{t('quality.effect.release', { quantity })}</p>
          <p>{t('quality.effect.reject', { quantity })}</p>
        </>
      )}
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
