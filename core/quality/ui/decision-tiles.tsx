import { KpiTile, KpiTiles, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { failedUnits, limitText, measureText, unitsInspected } from './decision-header-facts';
import type { InspectionView } from './inspection-view';
import { samplePlanLine } from './sample-summary';

export interface DecisionTilesProps {
  /** Null while there is no inspection: every figure then says why it has none. */
  view: InspectionView | null;
  /** How many handling units the lot has; the "of N" is left out when it is not known. */
  unitCount: number | undefined;
}

type Translate = ReturnType<typeof useMessages>;

/** Why this many units: the plan the inspection was started with, or the least the standard takes. */
function planWords({ run: { sample, standard } }: InspectionView, t: Translate): string {
  if (sample === null) {
    return t('quality.disposition.figure.unitsInspected.minimum', { count: standard.minimumUnits });
  }
  return sample.skipped ? t('quality.sample.skipped') : samplePlanLine(sample, standard, t);
}

/** What a further round was asked for; nothing for the first round. */
function roundWords({ run: { round, furtherUnits } }: InspectionView, t: Translate): string[] {
  if (furtherUnits === null) return [];
  return furtherUnits === 1
    ? [t('quality.disposition.sample.round.one', { round })]
    : [t('quality.disposition.sample.round', { round, count: furtherUnits })];
}

function UnitsInspectedTile({ view, unitCount }: DecisionTilesProps & { view: InspectionView }) {
  const t = useMessages();
  const inspected = String(unitsInspected(view.run));
  return (
    <KpiTile
      label={t('quality.disposition.figure.unitsInspected')}
      value={
        unitCount === undefined
          ? inspected
          : t('quality.disposition.figure.unitsInspected.value', {
              inspected,
              total: String(unitCount),
            })
      }
      detail={[planWords(view, t), ...roundWords(view, t)].join(' · ')}
    />
  );
}

function LotFigureTile({ view }: { view: InspectionView }) {
  const t = useMessages();
  const measure = view.run.lotResult?.measures[0];
  if (measure === undefined) {
    return (
      <KpiTile
        label={t('quality.disposition.figure.lotFigure')}
        value={textOrDash(null)}
        detail={t('quality.disposition.figure.lotFigure.pending')}
      />
    );
  }
  return (
    <KpiTile
      label={view.measureLabel(measure.code)}
      value={measureText(measure)}
      {...(measure.limit === null
        ? {}
        : {
            detail: t('quality.disposition.figure.lotFigure.limit', {
              limit: limitText(measure.limit),
            }),
          })}
    />
  );
}

function FailedUnitsTile({ view }: { view: InspectionView }) {
  const t = useMessages();
  const failed = failedUnits(view.run);
  return (
    <KpiTile
      label={t('quality.disposition.figure.failedUnits')}
      value={String(failed.length)}
      {...(failed.length === 0
        ? {}
        : { valueTone: 'negative', detail: failed.map((unit) => unit.label).join(', ') })}
    />
  );
}

/** The result tiles of the decision page. Without an inspection each says why it has no figure. */
export function DecisionTiles({ view, unitCount }: DecisionTilesProps) {
  const t = useMessages();
  const noValue = textOrDash(null);
  return (
    <KpiTiles>
      {view === null ? (
        <>
          <KpiTile
            label={t('quality.disposition.figure.sampleUnits')}
            value={noValue}
            detail={t('quality.disposition.figure.sampleUnits.reason')}
          />
          <KpiTile
            label={t('quality.disposition.figure.lotScore')}
            value={noValue}
            detail={t('quality.disposition.figure.results.reason')}
          />
          <KpiTile
            label={t('quality.disposition.figure.failedUnits')}
            value={noValue}
            detail={t('quality.disposition.figure.results.reason')}
          />
        </>
      ) : (
        <>
          <UnitsInspectedTile view={view} unitCount={unitCount} />
          <LotFigureTile view={view} />
          <FailedUnitsTile view={view} />
        </>
      )}
      <KpiTile
        label={t('quality.disposition.figure.groups')}
        value={noValue}
        detail={t('quality.disposition.figure.groups.reason')}
      />
    </KpiTiles>
  );
}
