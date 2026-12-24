import type {
  CountMeasures,
  QualityMeasures,
  ReceivingMeasures,
  StockMeasures,
} from '@loomtiq/contracts';
import type { StockByStateRead } from '@loomtiq/inventory/ui';
import {
  dockToStockHours,
  firstPassShare,
  recordAccuracyShare,
  sameDayShare,
  type ComparedFigure,
} from './compared-figures';
import type { ExportRow } from './executive-export';
import { tenthsOfPercent, tenthsText } from './measure-text';
import type { Translate } from './measure-tile';

type StatesShown = Extract<StockByStateRead, { kind: 'ready' }>['value'];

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
  const { waitingCount } = measures.dockToStock.current;
  if (waitingCount === 0) {
    return [median];
  }
  const waiting = {
    measure: t('overview.executive.export.waiting'),
    value: String(waitingCount),
    unit: t('overview.executive.export.receipts'),
  };
  return [median, waiting];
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

/** A state held in two units has two rows: quantities of different units are never added. */
export function stockByStateRows(states: StatesShown): ExportRow[] {
  return states.flatMap(({ label, quantities }) =>
    quantities.map(({ value, unit }) => ({ measure: label, value, unit })),
  );
}
