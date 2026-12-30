import type {
  HeadlineMeasure,
  LotFigures,
  QualityTrend,
  SupplierQuality,
} from '@loomtiq/contracts';
import {
  compareDecimal,
  formatDecimal,
  parseDecimal,
  plainString,
  subtractDecimal,
} from '@loomtiq/decimal';
import { formatPlainDate } from '@loomtiq/ui/form';
import type { useMessages } from '@loomtiq/ui/shell';

/** The figures of the supplier quality page as text, so that the page and its file show the same ones. */

export type Messages = ReturnType<typeof useMessages>;

const PERCENT = '100';
const PERCENT_DECIMALS = 1;
/** The mean of whole numbers, such as failed samples, still needs one decimal. */
const FEWEST_AVERAGE_DECIMALS = 1;
const NAME_SEPARATOR = ' ';
const FIGURE_LOCALE = 'en-US';

/** As many as the text shows: "12.0" has one. */
function decimalPlaces(text: string): number {
  return text.split('.')[1]?.length ?? 0;
}

function rounded(value: string, decimals: number): string {
  return parseDecimal(value).toFixed(decimals);
}

/** The part as a percentage of the whole, such as "91.2". Null when there is no whole to measure. */
export function percentText(part: number, whole: number): string | null {
  return whole === 0
    ? null
    : parseDecimal(String(part)).times(PERCENT).dividedBy(whole).toFixed(PERCENT_DECIMALS);
}

/** The average as the page shows it, such as "12.6". Null when no lot was scored. */
export function averageText(
  average: string | null,
  measure: HeadlineMeasure | null,
): string | null {
  return average === null
    ? null
    : rounded(average, Math.max(measure?.decimals ?? 0, FEWEST_AVERAGE_DECIMALS));
}

/** The limit without the zeros behind it, such as "20". */
export const limitText = (limit: string) => plainString(parseDecimal(limit));

/** "4,820": thousands are grouped, so that a large count reads at a glance. */
export function countText(count: number): string {
  return formatDecimal(String(count), FIGURE_LOCALE, 0);
}

/** "5 Oct" for the week that starts on that Monday. Twelve weeks never hold one day twice. */
export function weekText(weekStartsOn: string): string {
  return formatPlainDate(weekStartsOn).split(NAME_SEPARATOR).slice(0, 2).join(NAME_SEPARATOR);
}

/** "Oct 2026" for the first day of that month. */
function monthText(monthStartsOn: string): string {
  return formatPlainDate(monthStartsOn).split(NAME_SEPARATOR).slice(1).join(NAME_SEPARATOR);
}

interface TileChange {
  readonly direction: 'up' | 'down';
  /** Without a sign: the direction says it. */
  readonly size: string;
  readonly isBetter: boolean;
}

export interface QualityTile {
  readonly label: string;
  /** A plain decimal. Null when there is nothing to measure, never 0. */
  readonly figure: string | null;
  readonly unit: 'lots' | 'percent' | 'none';
  /** Beside the same number of months before. Null when nothing changed or nothing compares. */
  readonly change: TileChange | null;
  readonly detail: string;
  readonly isBad?: boolean;
}

function changeOf(
  current: string | null,
  previous: string | null,
  better: TileChange['direction'],
): TileChange | null {
  if (current === null || previous === null || compareDecimal(current, previous) === 0) {
    return null;
  }
  const isUp = compareDecimal(current, previous) > 0;
  const direction = isUp ? 'up' : 'down';
  return {
    direction,
    size: rounded(
      isUp ? subtractDecimal(current, previous) : subtractDecimal(previous, current),
      Math.max(decimalPlaces(current), decimalPlaces(previous)),
    ),
    isBetter: direction === better,
  };
}

interface ComparedFigures {
  readonly current: LotFigures;
  readonly previous: LotFigures;
}

/** The figures of the chosen supplier, or of all. Null when that supplier has no lot in the periods. */
function chosenFigures(
  { total, suppliers }: SupplierQuality,
  supplierId: string | undefined,
): ComparedFigures | null {
  return supplierId === undefined
    ? total
    : (suppliers.find(({ supplier }) => supplier.id === supplierId)?.figures ?? null);
}

function firstPassTile(t: Messages, { current, previous }: ComparedFigures): QualityTile {
  const share = ({ firstPass }: LotFigures) => percentText(firstPass.passed, firstPass.decided);
  const { passed, decided } = current.firstPass;
  return {
    label: t('quality.mis.tile.firstPass'),
    figure: share(current),
    unit: 'percent',
    change: changeOf(share(current), share(previous), 'up'),
    detail: t('quality.mis.tile.ofDecided', {
      passed: countText(passed),
      decided: countText(decided),
    }),
  };
}

function averageTile(
  t: Messages,
  measure: HeadlineMeasure | null,
  { current, previous }: ComparedFigures,
): QualityTile {
  const average = ({ headline }: LotFigures) => averageText(headline.average, measure);
  return {
    label: measure?.label ?? t('quality.mis.average'),
    figure: average(current),
    unit: 'none',
    // A headline measure counts what is wrong with a lot, so less of it is better.
    change: changeOf(average(current), average(previous), 'down'),
    detail:
      measure === null
        ? t('quality.mis.tile.noMeasure')
        : t('quality.mis.tile.ofScored', { count: countText(current.headline.scoredLots) }),
  };
}

function lotTiles(t: Messages, { current, previous }: ComparedFigures) {
  const { inspected, rejected } = current.lots;
  const rejectedShare = percentText(rejected, inspected);
  const lotsInspected: QualityTile = {
    label: t('quality.mis.tile.inspected'),
    figure: String(inspected),
    unit: 'lots',
    change: null,
    detail: t('quality.mis.tile.before', { count: countText(previous.lots.inspected) }),
  };
  const lotsRejected: QualityTile = {
    label: t('quality.mis.tile.rejected'),
    figure: String(rejected),
    unit: 'lots',
    change: null,
    detail:
      rejectedShare === null
        ? t('quality.mis.noLots')
        : t('quality.mis.tile.ofLots', { figure: rejectedShare }),
    isBad: rejected > 0,
  };
  return { lotsInspected, lotsRejected };
}

function emptyTile(label: string, reason: string): QualityTile {
  return { label, figure: null, unit: 'none', change: null, detail: reason };
}

/** The six figures of the mockup, for the chosen supplier or for all. Two of them wait. */
export function qualityTiles(
  t: Messages,
  quality: SupplierQuality,
  supplierId: string | undefined,
): QualityTile[] {
  const waiting = [
    emptyTile(t('quality.mis.tile.concessions'), t('quality.mis.tile.concessions.reason')),
    emptyTile(t('quality.mis.tile.turnaround'), t('quality.mis.tile.turnaround.reason')),
  ];
  const figures = chosenFigures(quality, supplierId);
  if (figures === null) {
    const labels = [
      t('quality.mis.tile.inspected'),
      t('quality.mis.tile.firstPass'),
      quality.headlineMeasure?.label ?? t('quality.mis.average'),
      t('quality.mis.tile.rejected'),
    ];
    return [...labels.map((label) => emptyTile(label, t('quality.mis.noLots'))), ...waiting];
  }
  const { lotsInspected, lotsRejected } = lotTiles(t, figures);
  return [
    lotsInspected,
    firstPassTile(t, figures),
    averageTile(t, quality.headlineMeasure, figures),
    lotsRejected,
    ...waiting,
  ];
}

/** What the page says when its figures start later than the months chosen. Null when they do not. */
export function lateStartText(
  t: Messages,
  { period, figuresStartOn }: SupplierQuality,
): string | null {
  return figuresStartOn !== null && figuresStartOn > period.startsOn
    ? t('quality.mis.startsLater', { month: monthText(figuresStartOn) })
    : null;
}

/** The score without zeros behind it, after its grade: "A · 92". Null without a score. */
export function scoreText({ score }: SupplierQuality['suppliers'][number]): string | null {
  return score && `${score.grade} · ${plainString(parseDecimal(score.value))}`;
}

export interface DefectShare {
  readonly label: string;
  readonly defects: number;
  /** Of all defects, such as "31.0". */
  readonly percent: string;
}

/** The defects found most often and the others together, each with its share of all. */
export function defectShares(
  t: Messages,
  { total, largest, other }: QualityTrend['defects'],
): DefectShare[] {
  const others = other === 0 ? [] : [{ label: t('quality.mis.defects.other'), defects: other }];
  return [...largest, ...others].flatMap(({ label, defects }) => {
    const percent = percentText(defects, total);
    return percent === null ? [] : [{ label, defects, percent }];
  });
}

/** "Last 3 months"; one month is the running one. */
export function periodText(t: Messages, months: number): string {
  return months === 1 ? t('quality.mis.period.one') : t('quality.mis.period.other', { months });
}
