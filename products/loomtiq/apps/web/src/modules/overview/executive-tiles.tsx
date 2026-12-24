import { useCallback } from 'react';
import type { ReceivingMeasures, ReportPeriod, StockMeasures } from '@loomtiq/contracts';
import type { InventoryMeasuresApi } from '@loomtiq/inventory/ui';
import type { PurchasingMeasuresApi } from '@loomtiq/purchasing/ui';
import { KpiTiles, textOrDash } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';
import { changeBetween, tenthsOfHours, tenthsOfPercent, tenthsText } from './measure-text';
import {
  MeasureTile,
  ReadStatus,
  useMeasures,
  type TileFigures,
  type Translate,
} from './measure-tile';
import { PostingsTile, type PostingsTileProps } from './postings-tile';

type StockMeasuresApi = Pick<InventoryMeasuresApi, 'stockMeasures'>;
type ReceivingMeasuresApi = Pick<PurchasingMeasuresApi, 'receivingMeasures'>;

const DETAIL_SEPARATOR = ' · ';

const valueKeys = {
  hours: 'overview.executive.tile.hours',
  percent: 'overview.executive.tile.percent',
} as const satisfies Record<string, MessageKey>;

const changeKeys = {
  hours: 'overview.executive.tile.hoursChange',
  percent: 'overview.executive.tile.pointsChange',
} as const satisfies Record<string, MessageKey>;

interface PeriodMeasure {
  unit: keyof typeof valueKeys;
  /** The direction that is good news. */
  betterWhen: 'up' | 'down';
  /** In tenths of the unit; null when the period had nothing to measure. */
  current: number | null;
  previous: number | null;
  /** A line of its own, whether or not there is a figure. */
  note?: string;
}

/** A period's figure with its change from the period before, in words and with an arrow. */
function periodFigures(t: Translate, measure: PeriodMeasure): TileFigures {
  const { unit, betterWhen, current, previous, note } = measure;
  if (current === null) {
    const reason = t('overview.executive.tile.nothingToMeasure');
    return { value: textOrDash(null), detail: joinDetails(reason, note) };
  }
  const value = t(valueKeys[unit], { figure: tenthsText(current) });
  const change = changeBetween(current, previous);
  if (change === null) {
    return { value, detail: note };
  }
  if (change.direction === 'same') {
    return { value, detail: joinDetails(t('overview.executive.tile.noChange'), note) };
  }
  return {
    value,
    delta: {
      direction: change.direction,
      text: t(changeKeys[unit], { figure: tenthsText(change.tenths) }),
      tone: change.direction === betterWhen ? 'positive' : 'negative',
    },
    detail: note,
  };
}

function joinDetails(...details: (string | undefined)[]): string {
  return details.filter((detail) => detail !== undefined).join(DETAIL_SEPARATOR);
}

function dockToStockFigures(
  t: Translate,
  { current, previous }: ReceivingMeasures['dockToStock'],
): TileFigures {
  const { waitingCount } = current;
  const waitingKey =
    waitingCount === 1
      ? 'overview.executive.tile.waiting.one'
      : 'overview.executive.tile.waiting.other';
  return periodFigures(t, {
    unit: 'hours',
    betterWhen: 'down',
    current: tenthsOfHours(current.medianMinutes),
    previous: tenthsOfHours(previous.medianMinutes),
    note: waitingCount === 0 ? undefined : t(waitingKey, { count: waitingCount }),
  });
}

function sameDayFigures(
  t: Translate,
  { current, previous }: ReceivingMeasures['confirmedSameDay'],
): TileFigures {
  return periodFigures(t, {
    unit: 'percent',
    betterWhen: 'up',
    current: tenthsOfPercent(current.sameDay, current.confirmed),
    previous: tenthsOfPercent(previous.sameDay, previous.confirmed),
  });
}

function stockOnHoldFigures(
  t: Translate,
  { heldStockLines, stockLines }: StockMeasures,
): TileFigures {
  const share = tenthsOfPercent(heldStockLines, stockLines);
  if (share === null) {
    return { value: textOrDash(null), detail: t('inventory.home.empty') };
  }
  return {
    value: t(valueKeys.percent, { figure: tenthsText(share) }),
    detail: t('overview.executive.tile.ofStockLines'),
  };
}

interface ReceivingTilesProps {
  api: ReceivingMeasuresApi;
  period: ReportPeriod;
  onOpenInbound: () => void;
}

function ReceivingTiles({ api, period, onOpenInbound }: ReceivingTilesProps) {
  const measures = useMeasures(useCallback(() => api.receivingMeasures(period), [api, period]));
  return (
    <>
      <MeasureTile
        labelKey="overview.executive.tile.dockToStock"
        measures={measures}
        figuresOf={(t, { dockToStock }) => dockToStockFigures(t, dockToStock)}
        onOpen={onOpenInbound}
      />
      <MeasureTile
        labelKey="overview.executive.tile.sameDay"
        measures={measures}
        figuresOf={(t, { confirmedSameDay }) => sameDayFigures(t, confirmedSameDay)}
        onOpen={onOpenInbound}
      />
      <ReadStatus kind={measures.read.kind} subjectKey="overview.executive.tiles.receiving" />
    </>
  );
}

function StockOnHoldTile({ api, onOpenStock }: { api: StockMeasuresApi; onOpenStock: () => void }) {
  const measures = useMeasures(useCallback(() => api.stockMeasures(), [api]));
  return (
    <>
      <MeasureTile
        labelKey="overview.executive.tile.stockOnHold"
        measures={measures}
        figuresOf={stockOnHoldFigures}
        onOpen={onOpenStock}
      />
      <ReadStatus kind={measures.read.kind} subjectKey="overview.executive.tile.stockOnHold" />
    </>
  );
}

export interface ExecutiveTilesProps {
  period: ReportPeriod;
  /** Left out when the person may not see arrivals. */
  receivingApi?: ReceivingMeasuresApi;
  /** Left out when the person may not see stock. */
  stockApi?: StockMeasuresApi;
  /** Left out when the person may not see deliveries, or works at no branch. */
  postings?: PostingsTileProps;
  onOpenInbound: () => void;
  onOpenStock: () => void;
}

/** The measures of the active branch, in the design's order. Each read loads, fails and tries again on its own. */
export function ExecutiveTiles({
  period,
  receivingApi,
  stockApi,
  postings,
  onOpenInbound,
  onOpenStock,
}: ExecutiveTilesProps) {
  return (
    <KpiTiles>
      {receivingApi ? (
        <ReceivingTiles api={receivingApi} period={period} onOpenInbound={onOpenInbound} />
      ) : null}
      {stockApi ? <StockOnHoldTile api={stockApi} onOpenStock={onOpenStock} /> : null}
      {postings ? <PostingsTile {...postings} /> : null}
    </KpiTiles>
  );
}
