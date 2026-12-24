import { useCallback } from 'react';
import type { ArrivalPackages, StockMeasures } from '@loomtiq/contracts';
import type { InventoryMeasuresApi } from '@loomtiq/inventory/ui';
import type { PurchasingMeasuresApi } from '@loomtiq/purchasing/ui';
import { BarList } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { pipelineRows } from './executive-export-rows';
import { LoadedCard } from './loaded-card';
import { countText, tenthsOfPercent, tenthsText } from './measure-text';

const stageKeys = {
  expected: 'overview.executive.pipeline.expected',
  atGate: 'overview.executive.pipeline.atGate',
  receiptOpen: 'overview.executive.pipeline.receiptOpen',
  inInspection: 'overview.executive.pipeline.inInspection',
  awaitingPutAway: 'overview.executive.pipeline.awaitingPutAway',
} as const satisfies Record<string, MessageKey>;

type PipelineStage = keyof typeof stageKeys;

/** Every stage but the first: the packages are here, and someone has to act on them. */
const ARRIVED_STAGE_COUNT = Object.keys(stageKeys).length - 1;

interface PipelineBar {
  stage: PipelineStage;
  packages: number;
}

/** The bars in the order the packages move. The bars of a read that was not made are left out. */
function barsOf(arrivals?: ArrivalPackages, stock?: StockMeasures): PipelineBar[] {
  const arriving: PipelineBar[] = arrivals
    ? [
        { stage: 'expected', packages: arrivals.expectedNextSevenDays },
        { stage: 'atGate', packages: arrivals.atGateOrUnloading },
        { stage: 'receiptOpen', packages: arrivals.receiptOpen },
      ]
    : [];
  const inStore: PipelineBar[] = stock
    ? [
        { stage: 'inInspection', packages: stock.packagesInInspection },
        { stage: 'awaitingPutAway', packages: stock.packagesAwaitingPutAway },
      ]
    : [];
  return [...arriving, ...inStore];
}

function totalOf(bars: readonly PipelineBar[]): number {
  return bars.reduce((total, { packages }) => total + packages, 0);
}

/** The packages as a percentage of the whole they are compared with; 0 when that is 0. */
function shareText(packages: number, whole: number): string {
  return tenthsText(tenthsOfPercent(packages, whole) ?? 0);
}

/**
 * Where most of the arrived packages wait; of two equal stages the earlier one. Null when nothing
 * waits, or when a stage is missing and could be the larger one.
 */
function bottleneckOf(
  bars: readonly PipelineBar[],
): { stage: PipelineStage; share: string } | null {
  const arrived = bars.filter(({ stage }) => stage !== 'expected');
  const total = totalOf(arrived);
  if (arrived.length < ARRIVED_STAGE_COUNT || total === 0) {
    return null;
  }
  const largest = arrived.reduce((most, bar) => (bar.packages > most.packages ? bar : most));
  return { stage: largest.stage, share: shareText(largest.packages, total) };
}

/** Each bar is drawn against the longest one. */
function PipelineBars({ bars }: { bars: readonly PipelineBar[] }) {
  const t = useMessages();
  const longest = Math.max(...bars.map(({ packages }) => packages));
  const bottleneck = bottleneckOf(bars);
  return (
    <>
      <BarList
        shares="hidden"
        rows={bars.map(({ stage, packages }) => ({
          label: t(stageKeys[stage]),
          value: countText(packages),
          percent: shareText(packages, longest),
        }))}
      />
      {bottleneck ? (
        <p className="lq-section-note">
          {t('overview.executive.pipeline.bottleneck', {
            stage: t(stageKeys[bottleneck.stage]),
            percent: bottleneck.share,
          })}
        </p>
      ) : null}
    </>
  );
}

export interface PipelineCardProps {
  /** Left out when the person may not see arrivals. */
  arrivalsApi?: Pick<PurchasingMeasuresApi, 'arrivalPackages'>;
  /** Left out when the person may not see stock. */
  stockApi?: Pick<InventoryMeasuresApi, 'stockMeasures'>;
}

/** Where the active branch's packages are now. When one of its reads fails, the whole card says so. */
export function PipelineCard({ arrivalsApi, stockApi }: PipelineCardProps) {
  const t = useMessages();
  const load = useCallback(async () => {
    const [arrivals, stock] = await Promise.all([
      arrivalsApi?.arrivalPackages(),
      stockApi?.stockMeasures(),
    ]);
    return barsOf(arrivals, stock);
  }, [arrivalsApi, stockApi]);
  const notes = [
    ...(arrivalsApi ? [] : [t('overview.executive.pipeline.withoutArrivals')]),
    ...(stockApi ? [] : [t('overview.executive.pipeline.withoutStock')]),
  ];
  return (
    <LoadedCard<PipelineBar[]>
      part="pipeline"
      titleKey="overview.executive.pipeline.title"
      headerEnd={t('overview.executive.pipeline.unit')}
      load={load}
      rowsOf={(bars) =>
        pipelineRows(t, {
          stages: bars.map(({ stage, packages }) => ({ name: t(stageKeys[stage]), packages })),
          notes,
        })
      }
      errorKey="overview.executive.pipeline.error"
    >
      {(bars) => (
        <>
          <PipelineBars bars={bars} />
          {notes.map((note) => (
            <p key={note} className="lq-section-note">
              {note}
            </p>
          ))}
        </>
      )}
    </LoadedCard>
  );
}
