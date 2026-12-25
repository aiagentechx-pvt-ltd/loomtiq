import type { ComponentProps } from 'react';
import type {
  CountAccuracy,
  IdleStock,
  StockAge,
  StockMeasures,
  ZoneFill,
} from '@loomtiq/contracts';
import { KpiTile, KpiTiles, quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  countText,
  latestAccuracy,
  monthText,
  oldPackages,
  percentText,
  spaceUse,
} from './stock-health-figures';
import type { HealthPart, StockHealth } from './use-stock-health';

type Messages = ReturnType<typeof useMessages>;
type TileFigures = Pick<
  ComponentProps<typeof KpiTile>,
  'label' | 'value' | 'valueTone' | 'detail' | 'delta'
>;

const QUANTITY_SEPARATOR = ' · ';

function nothingToShow(label: string, reason: string): TileFigures {
  return { label, value: textOrDash(null), detail: reason };
}

function stockFigures(t: Messages, { packages, quantities }: StockAge): TileFigures {
  return {
    label: t('inventory.mis.tile.packages'),
    value: countText(packages),
    detail: quantities.map(quantityText).join(QUANTITY_SEPARATOR),
  };
}

function oldStockFigures(t: Messages, age: StockAge): TileFigures {
  const packages = oldPackages(age);
  if (packages === null || age.oldAfterDays === null) {
    return nothingToShow(t('inventory.mis.tile.old'), t('inventory.mis.tile.noDays'));
  }
  const label = t('inventory.mis.tile.olderThan', { days: age.oldAfterDays });
  const figure = percentText(packages, age.packages);
  if (figure === null) {
    return nothingToShow(label, t('inventory.mis.noStock'));
  }
  return {
    label,
    value: t('inventory.mis.percent', { figure }),
    valueTone: packages > 0 ? 'negative' : undefined,
    detail: t('inventory.mis.tile.ofPackages', {
      count: countText(packages),
      total: countText(age.packages),
    }),
  };
}

function idleFigures(t: Messages, { days, packages, items }: IdleStock): TileFigures {
  // Without days all stock counts as idle, which says nothing.
  if (days === null) {
    return nothingToShow(t('inventory.mis.tile.idle'), t('inventory.mis.tile.noDays'));
  }
  return {
    label: t('inventory.mis.tile.idleFor', { days }),
    value: countText(packages),
    detail: t('inventory.mis.tile.idleItems', { count: countText(items) }),
  };
}

function accuracyFigures(t: Messages, accuracy: CountAccuracy | null): TileFigures {
  const label = t('inventory.mis.tile.accuracy');
  const latest = accuracy && latestAccuracy(accuracy);
  if (latest === null) {
    return nothingToShow(label, t('inventory.mis.accuracy.empty'));
  }
  const { change, percent, monthStartsOn } = latest;
  const figures = {
    label,
    value: t('inventory.mis.percent', { figure: percent }),
    detail: monthText(monthStartsOn),
  };
  if (change === null || change.direction === 'same') {
    return figures;
  }
  return {
    ...figures,
    delta: {
      direction: change.direction,
      text: t('inventory.mis.tile.points', { figure: change.points }),
      tone: change.direction === 'up' ? 'positive' : 'negative',
    },
  };
}

function spaceFigures(t: Messages, fill: ZoneFill): TileFigures {
  const label = t('inventory.mis.tile.space');
  const use = spaceUse(fill);
  if (use === null) {
    return nothingToShow(label, t('inventory.mis.zone.noCapacity'));
  }
  return {
    label,
    value: t('inventory.mis.percent', { figure: use.percent }),
    detail: t('inventory.mis.tile.fullest', {
      zone: use.fullestZone.zone?.label ?? t('inventory.mis.zone.none'),
    }),
  };
}

function heldFigures(t: Messages, { heldStockLines, stockLines }: StockMeasures): TileFigures {
  const label = t('inventory.mis.tile.held');
  const figure = percentText(heldStockLines, stockLines);
  return figure === null
    ? nothingToShow(label, t('inventory.mis.noStock'))
    : {
        label,
        value: t('inventory.mis.percent', { figure }),
        detail: t('inventory.mis.tile.ofLines'),
      };
}

interface HealthTileProps<Value> {
  /** Names the tile until its read gives a label with the days in it. */
  label: string;
  part: HealthPart<Value>;
  figuresOf: (t: Messages, value: Value) => TileFigures;
}

/** A tile over one read. A failed one is read again when it is opened. */
function HealthTile<Value>({ label, part, figuresOf }: HealthTileProps<Value>) {
  const t = useMessages();
  if (part.read.kind === 'loading') {
    return <KpiTile {...nothingToShow(label, t('inventory.mis.tile.loading'))} />;
  }
  if (part.read.kind === 'failed') {
    return (
      <KpiTile {...nothingToShow(label, t('inventory.mis.tile.failed'))} onOpen={part.retry} />
    );
  }
  return <KpiTile {...figuresOf(t, part.read.value)} />;
}

/** The six figures of the mockup. Shares count packages or stock lines: units are never added. */
export function StockHealthTiles({ health }: { health: StockHealth }) {
  const t = useMessages();
  return (
    <KpiTiles>
      <HealthTile
        label={t('inventory.mis.tile.packages')}
        part={health.stockAge}
        figuresOf={stockFigures}
      />
      <HealthTile
        label={t('inventory.mis.tile.old')}
        part={health.stockAge}
        figuresOf={oldStockFigures}
      />
      <HealthTile
        label={t('inventory.mis.tile.idle')}
        part={health.idleStock}
        figuresOf={idleFigures}
      />
      {health.canSeeCounts ? (
        <HealthTile
          label={t('inventory.mis.tile.accuracy')}
          part={health.countAccuracy}
          figuresOf={accuracyFigures}
        />
      ) : null}
      <HealthTile
        label={t('inventory.mis.tile.space')}
        part={health.zoneFill}
        figuresOf={spaceFigures}
      />
      <HealthTile
        label={t('inventory.mis.tile.held')}
        part={health.stockMeasures}
        figuresOf={heldFigures}
      />
    </KpiTiles>
  );
}
