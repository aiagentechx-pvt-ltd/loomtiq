import type { CSSProperties, ReactNode } from 'react';
import { parseDecimal } from '@loomtiq/decimal';
import type { InspectionStandard, InspectionUnitView, Score } from '@loomtiq/contracts';
import { FactList, quantityText, SectionCard, StackedMeter, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { LENGTH_CHARACTERISTIC } from './defects-along-roll';
import {
  limitText,
  measureCodes,
  measureOf,
  measureText,
  type ScoreMeasure,
} from './score-measures';
import { gradeText, verdictLook } from './verdict-look';

const FULL_BAR = 100;
const FIGURE_SIZE = 44;
const WIDTH_CODE = 'cuttable_width';

/** The caption size of the type scale: the line under the figure holds the unit, length and width on one row. */
const figureLineStyle: CSSProperties = { margin: 0, fontSize: 12 };

const bigFigureStyle: CSSProperties = {
  fontSize: FIGURE_SIZE,
  fontWeight: 'var(--lq-font-weight-figure)',
  lineHeight: 1.15,
};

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
  /** `tablet` titles the card "This roll" and leads with one big figure. */
  layout?: 'tablet';
  /** Shown inside the card under the result, such as the unit's defects on a tablet. */
  children?: ReactNode;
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

function readingOf(unit: InspectionUnitView, code: string): string {
  const line = unit.measurements.find((entry) => entry.characteristicCode === code);
  return line === undefined ? '' : quantityText(line.value);
}

interface DeskFiguresProps {
  unit: InspectionUnitView;
  total: ScoreMeasure;
  figure: ScoreMeasure;
  standard: InspectionStandard | null;
}

/** The unit's total points and area, then the figure large with the line that says where it comes from. */
function DeskFigures({ unit, total, figure, standard }: DeskFiguresProps) {
  const t = useMessages();
  const length = readingOf(unit, LENGTH_CHARACTERISTIC);
  const width = readingOf(unit, WIDTH_CODE);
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
            key: 'area',
            label: t('inspection.capture.result.area'),
            value: t('inspection.capture.result.areaValue', { length, width }),
          },
        ]}
      />
      <p style={figureLineStyle}>{measureWords(standard, measureCodes.figure)}</p>
      <div style={bigFigureStyle}>{measureText(figure)}</div>
      <p style={figureLineStyle}>
        {t('inspection.capture.result.formula', { total: measureText(total), length, width })}
      </p>
    </>
  );
}

interface ScoredFiguresProps {
  unit: InspectionUnitView;
  layout?: 'tablet';
  score: Score;
  total: ScoreMeasure;
  figure: ScoreMeasure;
  standard: InspectionStandard | null;
}

/** The unit's two figures, the bar toward the limit and the verdict chip. */
function ScoredFigures({ unit, layout, score, total, figure, standard }: ScoredFiguresProps) {
  const t = useMessages();
  const look = verdictLook[score.verdict];
  const verdictWord = t(look.key);
  const figureText = measureText(figure);
  return (
    <>
      {layout === 'tablet' ? (
        <>
          <div style={bigFigureStyle}>{figureText}</div>
          <p style={figureLineStyle}>
            {t('inspection.capture.tablet.figureLine', {
              figure: measureWords(standard, measureCodes.figure).toLowerCase(),
              total: measureText(total),
              length: readingOf(unit, LENGTH_CHARACTERISTIC),
              width: readingOf(unit, WIDTH_CODE),
            })}
          </p>
        </>
      ) : (
        <DeskFigures unit={unit} total={total} figure={figure} standard={standard} />
      )}
      {figure.limit === null ? null : (
        <StackedMeter
          segments={[{ tone: look.meterTone, label: figureText, percent: barPercent(figure) }]}
        />
      )}
      <div className="lq-page-actions">
        {figure.limit === null ? null : (
          <span>{t('inspection.capture.result.limit', { limit: limitText(figure.limit) })}</span>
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
export function UnitResultCard({
  unit,
  unitLabel,
  standard,
  layout,
  children,
}: UnitResultCardProps) {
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
    <SectionCard
      title={
        layout === 'tablet'
          ? t('inspection.capture.tablet.thisRoll', { unitLabel: unitLabel.toLowerCase() })
          : t('inspection.capture.result.title', { unitLabel })
      }
    >
      {isScored ? (
        <ScoredFigures
          unit={unit}
          layout={layout}
          score={score}
          total={total}
          figure={figure}
          standard={standard}
        />
      ) : (
        <p role="status">
          {unit.missingCharacteristics.length > 0
            ? t('inspection.capture.result.missing', { names: missingNames(unit, standard) })
            : t('inspection.capture.result.waiting')}
        </p>
      )}
      {children}
    </SectionCard>
  );
}
