import type { CSSProperties } from 'react';
import type { InspectionRun, InspectionUnitView } from '@loomtiq/contracts';
import { unitsToInspect } from '@loomtiq/quality/ui';
import { SectionCard, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  limitText,
  measureCodes,
  measureOf,
  measureText,
  type ScoreMeasure,
} from './score-measures';
import { gradeText, verdictLook } from './verdict-look';

const lotFigureCode = 'average_points_per_area';

/** The label at one end of a row and its chip at the other, as the mockup sets them. */
const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
};

interface ScoredUnit {
  inspectionUnitId: string;
  label: string;
  figure: ScoreMeasure;
  look: (typeof verdictLook)[keyof typeof verdictLook];
  grade: string | null;
}

/** A unit whose figure the server has made; null for one that still misses a reading. */
function scoredUnit(unit: InspectionUnitView): ScoredUnit | null {
  const { inspectionUnitId, label, score, missingCharacteristics } = unit;
  const figure = measureOf(score, measureCodes.figure);
  if (score === null || figure === undefined || missingCharacteristics.length > 0) return null;
  return { inspectionUnitId, label, figure, look: verdictLook[score.verdict], grade: score.grade };
}

/** The lot figure with its limit and the lot's verdict, once the server has made it; until then, when it will show. */
function LotAverage({ run }: { run: InspectionRun }) {
  const t = useMessages();
  const lotFigure = measureOf(run.lotResult, lotFigureCode);
  if (run.lotResult === null || lotFigure === undefined) {
    return <p>{t('inspection.capture.lot.pending')}</p>;
  }
  if (lotFigure.limit === null) {
    return <p>{t('inspection.capture.lot.result', { figure: measureText(lotFigure) })}</p>;
  }
  const look = verdictLook[run.lotResult.verdict];
  return (
    <div style={rowStyle}>
      <span>
        {t('inspection.capture.lot.average', {
          figure: measureText(lotFigure),
          limit: limitText(lotFigure.limit),
        })}
      </span>
      <StatusChip tone={look.tone} shape={look.shape}>
        {t(look.key)}
      </StatusChip>
    </div>
  );
}

/** The units scored so far, how many are still to go, and the lot figure once the server has made it. */
export function LotSoFarCard({ run, layout }: { run: InspectionRun; layout?: 'tablet' }) {
  const t = useMessages();
  const scored = run.units.flatMap((unit) => scoredUnit(unit) ?? []);
  const toGo = unitsToInspect(run).filter((unit) => scoredUnit(unit) === null).length;
  return (
    <SectionCard title={t('inspection.capture.lot.title')}>
      {scored.map(({ inspectionUnitId, label, figure, look, grade }) => (
        <div
          key={inspectionUnitId}
          className={layout === 'tablet' ? 'lq-page-actions' : undefined}
          style={layout === 'tablet' ? undefined : rowStyle}
        >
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
      <LotAverage run={run} />
    </SectionCard>
  );
}
