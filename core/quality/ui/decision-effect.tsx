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
  /** The further units asked for; null while the number cannot be sent. */
  furtherUnits: number | null;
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

type EffectTextProps = Omit<DecisionEffectProps, 'row'> & { quantity: string };

/** What the choice does to the lot's stock, in sentences. */
function EffectText({ choice, quantity, unitTotal, rejectedCount, furtherUnits }: EffectTextProps) {
  const t = useMessages();
  if (choice === 'partial') {
    const released = unitTotal - rejectedCount;
    return <p>{t('quality.effect.partial', { released, rejected: rejectedCount })}</p>;
  }
  if (choice === 'hold') {
    const unitsKey =
      furtherUnits === 1 ? 'quality.effect.hold.units.one' : 'quality.effect.hold.units';
    return (
      <>
        <p>{t('quality.effect.hold', { quantity })}</p>
        {furtherUnits === null ? null : <p>{t(unitsKey, { count: furtherUnits })}</p>}
        <p>{t('quality.effect.hold.request')}</p>
      </>
    );
  }
  return (
    <>
      <p>{t('quality.effect.release', { quantity })}</p>
      <p>{t('quality.effect.reject', { quantity })}</p>
    </>
  );
}

/** What release and reject each do to the lot's stock, shown before the inspector decides. */
export function DecisionEffect({ row, ...effect }: DecisionEffectProps) {
  const t = useMessages();
  const { choice } = effect;
  return (
    <SectionCard title={t('quality.effect.heading')}>
      {choice === null || choice === 'hold' ? null : (
        <StackedMeter
          segments={
            choice === 'partial'
              ? partialSegments(t, effect)
              : [wholeLotSegment(t, { row, choice })]
          }
          legend
        />
      )}
      <EffectText {...effect} quantity={quantityText(row.lot.quantity)} />
      {choice === 'hold' ? null : <p className="lq-field-hint">{t('quality.effect.stockNote')}</p>}
      <SectionCard variant="inset" title={t('quality.effect.approvals')}>
        <p>{t('quality.effect.approvals.none')}</p>
      </SectionCard>
      <SectionCard variant="inset" title={t('quality.effect.after')}>
        <StatusRows
          rows={afterDecisionRows(choice).map((afterRow) => ({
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
