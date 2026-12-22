import type { InspectionRun } from '@loomtiq/contracts';
import { SectionCard, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { measureCodes, measureOf, measureText, type ScoreMeasure } from './score-measures';
import { gradeText, verdictLook } from './verdict-look';

const lotFigureCode = 'average_points_per_area';

interface ScoredUnit {
  inspectionUnitId: string;
  label: string;
  figure: ScoreMeasure;
  look: (typeof verdictLook)[keyof typeof verdictLook];
  grade: string | null;
}

/** The units whose figure the server has made: a unit still missing a reading has none. */
function scoredUnits(run: InspectionRun): ScoredUnit[] {
  return run.units.flatMap((unit) => {
    const figure = measureOf(unit.score, measureCodes.figure);
    if (unit.score === null || figure === undefined || unit.missingCharacteristics.length > 0) {
      return [];
    }
    return [
      {
        inspectionUnitId: unit.inspectionUnitId,
        label: unit.label,
        figure,
        look: verdictLook[unit.score.verdict],
        grade: unit.score.grade,
      },
    ];
  });
}

/** The units scored so far, how many are still to go, and the lot figure once the server has made it. */
export function LotSoFarCard({ run }: { run: InspectionRun }) {
  const t = useMessages();
  const scored = scoredUnits(run);
  const toGo = run.units.length - scored.length;
  const lotFigure = measureOf(run.lotResult, lotFigureCode);
  return (
    <SectionCard title={t('inspection.capture.lot.title')}>
      {scored.map(({ inspectionUnitId, label, figure, look, grade }) => (
        <div key={inspectionUnitId} className="lq-page-actions">
          <span>{label}</span>
          <StatusChip tone={look.tone} shape={look.shape}>
            {grade === null
              ? measureText(figure)
              : t('inspection.capture.lot.figure', {
                  figure: measureText(figure),
                  grade: gradeText(grade),
                })}
          </StatusChip>
        </div>
      ))}
      {toGo > 0 ? <p>{t('inspection.capture.lot.toGo', { count: toGo })}</p> : null}
      <p>
        {lotFigure === undefined
          ? t('inspection.capture.lot.pending')
          : t('inspection.capture.lot.result', { figure: measureText(lotFigure) })}
      </p>
    </SectionCard>
  );
}
