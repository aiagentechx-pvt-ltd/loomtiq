import { parseDecimal } from '@loomtiq/decimal';
import type { InspectionStandard, InspectionUnitView, Score } from '@loomtiq/contracts';
import { FactList, SectionCard, StackedMeter, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { measureCodes, measureOf, measureText, type ScoreMeasure } from './score-measures';
import { gradeText, verdictLook } from './verdict-look';

const FULL_BAR = 100;

/** How far the figure is toward its limit, 0 to 100, for the width of a bar. Not a quantity: nothing reads it back. */
function barPercent(measure: ScoreMeasure): number {
  if (measure.limit === null) return 0;
  const limit = parseDecimal(measure.limit);
  if (limit.lte(0)) return 0;
  const percent = parseDecimal(measure.value).dividedBy(limit).times(FULL_BAR);
  return Math.min(FULL_BAR, Math.max(0, percent.toDecimalPlaces(0).toNumber()));
}

export interface UnitResultCardProps {
  unit: InspectionUnitView;
  unitLabel: string;
  standard: InspectionStandard | null;
}

function missingNames(unit: InspectionUnitView, standard: InspectionStandard | null): string {
  return unit.missingCharacteristics
    .map(
      (code) =>
        standard?.characteristics.find((characteristic) => characteristic.code === code)?.label ??
        code,
    )
    .join(', ');
}

function measureWords(standard: InspectionStandard | null, code: string): string {
  return standard?.measures.find((measure) => measure.code === code)?.label ?? code;
}

interface ScoredFiguresProps {
  score: Score;
  total: ScoreMeasure;
  figure: ScoreMeasure;
  standard: InspectionStandard | null;
}

/** The unit's two figures, the bar toward the limit and the verdict chip. */
function ScoredFigures({ score, total, figure, standard }: ScoredFiguresProps) {
  const t = useMessages();
  const look = verdictLook[score.verdict];
  const verdictWord = t(look.key);
  const figureText = measureText(figure);
  return (
    <>
      <FactList
        entries={[
          {
            key: 'total',
            label: measureWords(standard, measureCodes.total),
            value: measureText(total),
          },
          {
            key: 'figure',
            label: measureWords(standard, measureCodes.figure),
            value: figureText,
          },
        ]}
      />
      {figure.limit === null ? null : (
        <StackedMeter
          segments={[{ tone: look.meterTone, label: figureText, percent: barPercent(figure) }]}
        />
      )}
      <div className="lq-page-actions">
        {figure.limit === null ? null : (
          <span>{t('inspection.capture.result.limit', { limit: figure.limit })}</span>
        )}
        <StatusChip tone={look.tone} shape={look.shape}>
          {score.grade === null
            ? verdictWord
            : t('inspection.capture.result.grade', {
                grade: gradeText(score.grade),
                verdict: verdictWord,
              })}
        </StatusChip>
      </div>
    </>
  );
}

/** The server's live result for the unit, or what is still needed before there is one. */
export function UnitResultCard({ unit, unitLabel, standard }: UnitResultCardProps) {
  const t = useMessages();
  const { score } = unit;
  const total = measureOf(score, measureCodes.total);
  const figure = measureOf(score, measureCodes.figure);
  const isScored =
    unit.missingCharacteristics.length === 0 &&
    score !== null &&
    total !== undefined &&
    figure !== undefined;
  return (
    <SectionCard title={t('inspection.capture.result.title', { unitLabel })}>
      {isScored ? (
        <ScoredFigures score={score} total={total} figure={figure} standard={standard} />
      ) : (
        <p role="status">
          {unit.missingCharacteristics.length > 0
            ? t('inspection.capture.result.missing', { names: missingNames(unit, standard) })
            : t('inspection.capture.result.waiting')}
        </p>
      )}
    </SectionCard>
  );
}
