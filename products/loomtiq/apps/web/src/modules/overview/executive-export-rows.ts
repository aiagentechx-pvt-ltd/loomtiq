import type {
  CountMeasures,
  IntegrationBacklog,
  QualityMeasures,
  ReceivingMeasures,
  StockMeasures,
} from '@loomtiq/contracts';
import type { StateShare } from '@loomtiq/inventory/ui';
import type { MessageKey } from '@loomtiq/ui/shell';
import {
  dockToStockHours,
  firstPassShare,
  recordAccuracyShare,
  sameDayShare,
  type ComparedFigure,
} from './compared-figures';
import { DOCK_TO_STOCK_TARGET_HOURS } from './dock-to-stock-target';
import type { ExportRow } from './executive-export';
import { tenthsOfHours, tenthsOfPercent, tenthsText } from './measure-text';
import type { Translate } from './measure-tile';
import type { DecisionText, Wait } from './open-decisions';

const PERCENT = '%';

/** Empty when there was nothing to measure, never 0. */
function decimalText(tenths: number | null): string {
  return tenths === null ? '' : tenthsText(tenths);
}

function comparedRow(
  measure: string,
  { current, previous }: ComparedFigure,
  unit: string,
): ExportRow {
  return { measure, value: decimalText(current), unit, previous: decimalText(previous) };
}

export function dockToStockRows(t: Translate, measures: ReceivingMeasures): ExportRow[] {
  const median = comparedRow(
    t('overview.executive.tile.dockToStock'),
    dockToStockHours(measures),
    t('overview.executive.export.hours'),
  );
  const target = {
    measure: t('overview.executive.export.dockToStockTarget'),
    value: DOCK_TO_STOCK_TARGET_HOURS,
    unit: t('overview.executive.export.hours'),
  };
  const { waitingCount } = measures.dockToStock.current;
  if (waitingCount === 0) {
    return [median, target];
  }
  const waiting = {
    measure: t('overview.executive.export.waiting'),
    value: String(waitingCount),
    unit: t('overview.executive.export.receipts'),
  };
  return [median, target, waiting];
}

export function sameDayRows(t: Translate, measures: ReceivingMeasures): ExportRow[] {
  return [comparedRow(t('overview.executive.tile.sameDay'), sameDayShare(measures), PERCENT)];
}

export function firstPassRows(t: Translate, measures: QualityMeasures): ExportRow[] {
  return [comparedRow(t('overview.executive.tile.firstPass'), firstPassShare(measures), PERCENT)];
}

export function recordAccuracyRows(t: Translate, measures: CountMeasures): ExportRow[] {
  const measure = t('overview.executive.tile.recordAccuracy');
  return [comparedRow(measure, recordAccuracyShare(measures), PERCENT)];
}

/** Stock now, so there is no period before it. */
export function stockOnHoldRows(
  t: Translate,
  { heldStockLines, stockLines }: StockMeasures,
): ExportRow[] {
  return [
    {
      measure: t('overview.executive.tile.stockOnHold'),
      value: decimalText(tenthsOfPercent(heldStockLines, stockLines)),
      unit: PERCENT,
    },
  ];
}

/** A sentence of the card that its figures cannot be read without, such as which branches they cover. */
function noteRow(note: string): ExportRow {
  return { measure: note, value: '', unit: '' };
}

/** Each state's share of the stock lines. Unlike the tiles, it covers all the person's branches. */
export function stockByStateRows(t: Translate, shares: readonly StateShare[]): ExportRow[] {
  if (shares.length === 0) {
    return [noteRow(t('inventory.home.empty'))];
  }
  return [
    ...shares.map(({ label, shownPercent }) => ({
      measure: label,
      value: shownPercent,
      unit: PERCENT,
    })),
    noteRow(t('inventory.shareByState.note')),
  ];
}

export function postingsRows(
  t: Translate,
  { pending, failed, olderThanOneDay }: IntegrationBacklog,
): ExportRow[] {
  const unit = t('overview.executive.export.documents');
  return [
    { measure: t('overview.executive.tile.postings'), value: String(pending + failed), unit },
    { measure: t('overview.executive.export.postingsFailed'), value: String(failed), unit },
    { measure: t('overview.executive.export.postingsOld'), value: String(olderThanOneDay), unit },
  ];
}

/** Each week is named by its Monday, as `YYYY-MM-DD`: a spreadsheet reads that as a date. */
export function weekRows(t: Translate, { weeks }: ReceivingMeasures): ExportRow[] {
  const unit = t('overview.executive.export.hours');
  return weeks.map(({ weekStartsOn, medianMinutes }) => ({
    measure: weekStartsOn,
    value: decimalText(tenthsOfHours(medianMinutes)),
    unit,
  }));
}

interface PipelineShown {
  stages: readonly { name: string; packages: number }[];
  /** The sentences below the bars, on the stages the person may not see. */
  notes: readonly string[];
}

export function pipelineRows(t: Translate, { stages, notes }: PipelineShown): ExportRow[] {
  const unit = t('overview.executive.export.packages');
  return [
    ...stages.map(({ name, packages }) => ({ measure: name, value: String(packages), unit })),
    ...notes.map(noteRow),
  ];
}

const waitUnitKeys = {
  hours: 'overview.executive.export.hours',
  days: 'overview.executive.export.days',
} as const satisfies Record<Wait['unit'], MessageKey>;

interface DecisionsShown {
  decisions: readonly DecisionText[];
  failedLists: readonly string[];
  /** The sentences below the table. */
  notes: readonly string[];
}

/** The decisions of the card with their age, the lists that did not load, then the card's notes. */
export function decisionRows(
  t: Translate,
  { decisions, failedLists, notes }: DecisionsShown,
): ExportRow[] {
  return [
    ...decisions.map(({ name, why, wait }) => ({
      measure: t('overview.executive.export.decision', { name, why }),
      value: wait === null ? '' : String(wait.amount),
      unit: wait === null ? '' : t(waitUnitKeys[wait.unit]),
    })),
    ...failedLists.map((list) => ({
      measure: list,
      value: t('overview.executive.export.failed'),
      unit: '',
    })),
    ...notes.map(noteRow),
  ];
}
