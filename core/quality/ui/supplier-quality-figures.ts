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
  roundDecimal,
  roundExact,
  subtractDecimal,
} from '@loomtiq/decimal';
import { formatPlainDate } from '@loomtiq/ui/form';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';

/** The figures of the supplier quality page as text, so that the page and its file show the same ones. */

export type Messages = ReturnType<typeof useMessages>;

const WHOLE_PERCENTAGE = '100';
const PERCENT_DECIMALS = 1;
/** The mean of whole numbers, such as failed samples, still needs one decimal. */
const FEWEST_AVERAGE_DECIMALS = 1;
/** The kit has no format without the day or the year. Its plain date reads "5 Oct 2026", so a part is dropped. */
const DATE_PART_SEPARATOR = ' ';
const FIGURE_LOCALE = 'en-US';

/** As many as the text shows: "12.0" has one. */
function decimalPlaces(text: string): number {
  return text.split('.')[1]?.length ?? 0;
}

/** The part as a percentage of the whole, such as "91.2". Null when there is no whole to measure. */
export function percentText(part: number, whole: number): string | null {
  return whole === 0
    ? null
    : roundExact(
        parseDecimal(String(part)).times(WHOLE_PERCENTAGE).dividedBy(whole),
        PERCENT_DECIMALS,
        'half-up',
      );
}

/** The average as the page shows it, such as "12.6". Null when no lot was scored. */
export function averageText(
  average: string | null,
  measure: HeadlineMeasure | null,
): string | null {
  return average === null
    ? null
    : roundDecimal(average, Math.max(measure?.decimals ?? 0, FEWEST_AVERAGE_DECIMALS), 'half-up');
}

/** The limit without the zeros behind it, such as "20". */
export const limitText = (limit: string) => plainString(parseDecimal(limit));

/** "4,820": thousands are grouped, so that a large count reads at a glance. */
export function countText(count: number): string {
  return formatDecimal(String(count), FIGURE_LOCALE, 0);
}

/** "5 Oct" for the week that starts on that Monday. Twelve weeks never hold one day twice. */
export function weekText(weekStartsOn: string): string {
  return formatPlainDate(weekStartsOn)
    .split(DATE_PART_SEPARATOR)
    .slice(0, 2)
    .join(DATE_PART_SEPARATOR);
}

/** "Oct 2026" for the first day of that month. */
function monthText(monthStartsOn: string): string {
  return formatPlainDate(monthStartsOn)
    .split(DATE_PART_SEPARATOR)
    .slice(1)
    .join(DATE_PART_SEPARATOR);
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
    size: roundDecimal(
      isUp ? subtractDecimal(current, previous) : subtractDecimal(previous, current),
      Math.max(decimalPlaces(current), decimalPlaces(previous)),
      'half-up',
    ),
    isBetter: direction === better,
  };
}

interface ComparedFigures {
  readonly current: LotFigures;
  /** Null when the branch kept no figures yet in all of these months: they are not months without lots. */
  readonly previous: LotFigures | null;
}

/** The figures of the chosen supplier, or of all. Null when that supplier has no lot in the periods. */
function chosenFigures(
  { total, suppliers, figuresStartOn, period }: SupplierQuality,
  supplierId: string | undefined,
): ComparedFigures | null {
  const figures =
    supplierId === undefined
      ? total
      : suppliers.find(({ supplier }) => supplier.id === supplierId)?.figures;
  if (figures === undefined) {
    return null;
  }
  const isComparable = figuresStartOn !== null && figuresStartOn <= period.previousStartsOn;
  return isComparable ? figures : { current: figures.current, previous: null };
}

function firstPassTile(t: Messages, { current, previous }: ComparedFigures): QualityTile {
  const share = ({ firstPass }: LotFigures) => percentText(firstPass.passed, firstPass.decided);
  const { passed, decided } = current.firstPass;
  return {
    label: t('quality.mis.tile.firstPass'),
    figure: share(current),
    unit: 'percent',
    change: changeOf(share(current), previous && share(previous), 'up'),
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
    change: changeOf(average(current), previous && average(previous), 'down'),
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
    detail:
      previous === null
        ? t('quality.mis.tile.noneBefore')
        : t('quality.mis.tile.before', { count: countText(previous.lots.inspected) }),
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

/** The figures without a value, such as while they load, each with the same reason. */
export function measuredTilesWithout(
  t: Messages,
  measure: HeadlineMeasure | null,
  reason: string,
): QualityTile[] {
  return [
    t('quality.mis.tile.inspected'),
    t('quality.mis.tile.firstPass'),
    measure?.label ?? t('quality.mis.average'),
    t('quality.mis.tile.rejected'),
  ].map((label) => emptyTile(label, reason));
}

/** The two figures of the mockup that nothing measures yet. */
export function waitingTiles(t: Messages): QualityTile[] {
  return [
    emptyTile(t('quality.mis.tile.concessions'), t('quality.mis.tile.concessions.reason')),
    emptyTile(t('quality.mis.tile.turnaround'), t('quality.mis.tile.turnaround.reason')),
  ];
}

/** The four measured figures of the mockup, for the chosen supplier or for all. */
export function measuredTiles(
  t: Messages,
  quality: SupplierQuality,
  supplierId: string | undefined,
): QualityTile[] {
  const { headlineMeasure } = quality;
  const figures = chosenFigures(quality, supplierId);
  if (figures === null) {
    return measuredTilesWithout(t, headlineMeasure, t('quality.mis.noLots'));
  }
  const { lotsInspected, lotsRejected } = lotTiles(t, figures);
  return [
    lotsInspected,
    firstPassTile(t, figures),
    averageTile(t, headlineMeasure, figures),
    lotsRejected,
  ];
}

/** The name of the chosen supplier. While the suppliers are not read, nobody knows if it has lots. */
export function supplierText(
  t: Messages,
  quality: SupplierQuality | null,
  supplierId: string | undefined,
): string {
  if (supplierId === undefined) {
    return t('quality.mis.supplier.all');
  }
  if (quality === null) {
    return t('quality.mis.supplier.chosen');
  }
  const chosen = quality.suppliers.find(({ supplier }) => supplier.id === supplierId);
  return chosen?.supplier.name ?? t('quality.mis.supplier.noLots');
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

/** What a card and the file say when there is nothing to list. Null when there is something. */
export function suppliersEmptyKey({ suppliers }: SupplierQuality): MessageKey | null {
  return suppliers.length === 0 ? 'quality.mis.suppliers.empty' : null;
}

export function weeksEmptyKey({ weeks }: QualityTrend): MessageKey | null {
  return weeks.every(({ average }) => average === null) ? 'quality.mis.weeks.empty' : null;
}

export function defectsEmptyKey({ defects }: QualityTrend): MessageKey | null {
  return defects.total === 0 ? 'quality.mis.defects.empty' : null;
}
