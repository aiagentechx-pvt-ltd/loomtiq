import { useCallback } from 'react';
import type {
  CountMeasures,
  QualityMeasures,
  ReceivingMeasures,
  ReportPeriod,
  StockMeasures,
} from '@loomtiq/contracts';
import type { InventoryMeasuresApi } from '@loomtiq/inventory/ui';
import type { PurchasingMeasuresApi } from '@loomtiq/purchasing/ui';
import type { QualityReadApi } from '@loomtiq/quality/ui';
import { KpiTiles, textOrDash } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';
import { runsAddress } from '../integration/connector-addresses';
import { executivePaths } from './executive-paths';
import { changeBetween, tenthsOfHours, tenthsOfPercent, tenthsText } from './measure-text';
import {
  MeasureTile,
  OneMeasureTile,
  ReadStatus,
  useMeasures,
  type TileFigures,
  type Translate,
} from './measure-tile';
import { PostingsTile, type PostingsTileProps } from './postings-tile';

type StockMeasuresApi = Pick<InventoryMeasuresApi, 'stockMeasures'>;
type CountMeasuresApi = Pick<InventoryMeasuresApi, 'countMeasures'>;
type QualityMeasuresApi = Pick<QualityReadApi, 'measures'>;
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

function dockToStockFigures(t: Translate, { dockToStock }: ReceivingMeasures): TileFigures {
  const { current, previous } = dockToStock;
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

/** A share of which more is better, with its change. In tenths of a percent. */
function shareFigures(t: Translate, current: number | null, previous: number | null): TileFigures {
  return periodFigures(t, { unit: 'percent', betterWhen: 'up', current, previous });
}

function sameDayFigures(t: Translate, { confirmedSameDay }: ReceivingMeasures): TileFigures {
  const { current, previous } = confirmedSameDay;
  return shareFigures(
    t,
    tenthsOfPercent(current.sameDay, current.confirmed),
    tenthsOfPercent(previous.sameDay, previous.confirmed),
  );
}

function firstPassFigures(t: Translate, { firstPass }: QualityMeasures): TileFigures {
  const { current, previous } = firstPass;
  return shareFigures(
    t,
    tenthsOfPercent(current.passed, current.decided),
    tenthsOfPercent(previous.passed, previous.decided),
  );
}

function recordAccuracyFigures(t: Translate, { accuracy }: CountMeasures): TileFigures {
  const { current, previous } = accuracy;
  return shareFigures(
    t,
    tenthsOfPercent(current.matchedLines, current.countedLines),
    tenthsOfPercent(previous.matchedLines, previous.countedLines),
  );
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

type OpenPath = (path: string) => void;

interface PeriodTilesProps<Api> {
  api: Api;
  period: ReportPeriod;
  onOpenPath: OpenPath;
}

function ReceivingTiles({ api, period, onOpenPath }: PeriodTilesProps<ReceivingMeasuresApi>) {
  const measures = useMeasures(useCallback(() => api.receivingMeasures(period), [api, period]));
  const openInbound = () => {
    onOpenPath(executivePaths.inbound);
  };
  return (
    <>
      <MeasureTile
        labelKey="overview.executive.tile.dockToStock"
        measures={measures}
        figuresOf={dockToStockFigures}
        onOpen={openInbound}
      />
      <MeasureTile
        labelKey="overview.executive.tile.sameDay"
        measures={measures}
        figuresOf={sameDayFigures}
        onOpen={openInbound}
      />
      <ReadStatus kind={measures.read.kind} subjectKey="overview.executive.tiles.receiving" />
    </>
  );
}

function FirstPassTile({ api, period, onOpenPath }: PeriodTilesProps<QualityMeasuresApi>) {
  const load = useCallback(() => api.measures({ period }), [api, period]);
  return (
    <OneMeasureTile
      labelKey="overview.executive.tile.firstPass"
      load={load}
      figuresOf={firstPassFigures}
      onOpen={() => {
        onOpenPath(executivePaths.worklist);
      }}
    />
  );
}

function StockOnHoldTile({ api, onOpenPath }: { api: StockMeasuresApi; onOpenPath: OpenPath }) {
  const load = useCallback(() => api.stockMeasures(), [api]);
  return (
    <OneMeasureTile
      labelKey="overview.executive.tile.stockOnHold"
      load={load}
      figuresOf={stockOnHoldFigures}
      onOpen={() => {
        onOpenPath(executivePaths.stock);
      }}
    />
  );
}

function RecordAccuracyTile({ api, period, onOpenPath }: PeriodTilesProps<CountMeasuresApi>) {
  const load = useCallback(() => api.countMeasures({ period }), [api, period]);
  return (
    <OneMeasureTile
      labelKey="overview.executive.tile.recordAccuracy"
      load={load}
      figuresOf={recordAccuracyFigures}
      onOpen={() => {
        onOpenPath(executivePaths.stockCounts);
      }}
    />
  );
}

export interface ExecutiveTilesProps {
  period: ReportPeriod;
  /** Each api is left out when the person may not see what it reads. */
  receivingApi?: ReceivingMeasuresApi;
  qualityApi?: QualityMeasuresApi;
  stockApi?: StockMeasuresApi;
  countApi?: CountMeasuresApi;
  /** Left out when the person may not see deliveries, or works at no branch. */
  postings?: Pick<PostingsTileProps, 'api' | 'branchId'>;
  onOpenPath: OpenPath;
}

/** The measures of the active branch, in the design's order. Each read loads, fails and tries again on its own. */
export function ExecutiveTiles({
  period,
  receivingApi,
  qualityApi,
  stockApi,
  countApi,
  postings,
  onOpenPath,
}: ExecutiveTilesProps) {
  const shared = { period, onOpenPath };
  return (
    <KpiTiles>
      {receivingApi ? <ReceivingTiles api={receivingApi} {...shared} /> : null}
      {qualityApi ? <FirstPassTile api={qualityApi} {...shared} /> : null}
      {stockApi ? <StockOnHoldTile api={stockApi} onOpenPath={onOpenPath} /> : null}
      {countApi ? <RecordAccuracyTile api={countApi} {...shared} /> : null}
      {postings ? (
        <PostingsTile
          {...postings}
          onOpen={(connectionId) => {
            onOpenPath(runsAddress(connectionId));
          }}
        />
      ) : null}
    </KpiTiles>
  );
}
