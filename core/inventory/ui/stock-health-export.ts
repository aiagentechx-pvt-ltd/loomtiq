import type {
  CountAccuracy,
  IdleStock,
  StockAge,
  StockMeasures,
  ZoneFill,
} from '@loomtiq/contracts';
import { toCsv } from '@loomtiq/csv';
import { unitSymbol } from '@loomtiq/ui/form';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';
import {
  idleLineName,
  latestAccuracy,
  monthAccuracies,
  monthText,
  oldPackages,
  percentText,
  spaceUse,
} from './stock-health-figures';
import type { HealthPart, StockHealth } from './use-stock-health';

type Messages = ReturnType<typeof useMessages>;
/** Measure, value and unit. Every number is a plain decimal, and its unit stands beside it. */
type FigureLine = readonly [measure: string, value: string, unit: string];

const tilesSection = 'inventory.mis.export.tiles';
const PERCENT = '%';
/** Nothing to measure, never 0. */
const NO_FIGURE = '';

export interface StockHealthExport {
  readonly branchName: string;
  readonly businessDate: string;
  readonly health: StockHealth;
}

function ageTileLines(t: Messages, age: StockAge): FigureLine[] {
  const { packages, quantities, oldAfterDays } = age;
  const old = oldPackages(age);
  return [
    [t('inventory.mis.tile.packages'), String(packages), t('inventory.mis.export.packages')],
    ...quantities.map(({ value, unit }): FigureLine => [
      t('inventory.mis.export.quantity'),
      value,
      unitSymbol(unit),
    ]),
    oldAfterDays === null || old === null
      ? [t('inventory.mis.tile.old'), NO_FIGURE, PERCENT]
      : [
          t('inventory.mis.tile.olderThan', { days: oldAfterDays }),
          percentText(old, packages) ?? NO_FIGURE,
          PERCENT,
        ],
  ];
}

function idleTileLines(t: Messages, { days, packages, items }: IdleStock): FigureLine[] {
  if (days === null) {
    return [[t('inventory.mis.tile.idle'), NO_FIGURE, t('inventory.mis.export.packages')]];
  }
  const label = t('inventory.mis.tile.idleFor', { days });
  return [
    [label, String(packages), t('inventory.mis.export.packages')],
    [label, String(items), t('inventory.mis.export.items')],
  ];
}

function accuracyTileLines(t: Messages, accuracy: CountAccuracy | null): FigureLine[] {
  const latest = accuracy && latestAccuracy(accuracy);
  return [[t('inventory.mis.tile.accuracy'), latest?.percent ?? NO_FIGURE, PERCENT]];
}

function spaceTileLines(t: Messages, fill: ZoneFill): FigureLine[] {
  return [[t('inventory.mis.tile.space'), spaceUse(fill)?.percent ?? NO_FIGURE, PERCENT]];
}

function heldTileLines(t: Messages, { heldStockLines, stockLines }: StockMeasures): FigureLine[] {
  const share = percentText(heldStockLines, stockLines) ?? NO_FIGURE;
  return [[t('inventory.mis.tile.held'), share, PERCENT]];
}

function bandLines(t: Messages, { bands, packages }: StockAge): FigureLine[] {
  return (bands ?? []).map((band) => [
    band.label,
    percentText(band.packages, packages) ?? NO_FIGURE,
    PERCENT,
  ]);
}

function zoneLines(t: Messages, { zones }: ZoneFill): FigureLine[] {
  return zones.map(({ zone, sharePercent }) => [
    zone?.label ?? t('inventory.mis.zone.none'),
    sharePercent ?? t('inventory.mis.zone.noCapacity'),
    sharePercent === null ? '' : PERCENT,
  ]);
}

function idleStockLines(t: Messages, { lines }: IdleStock): FigureLine[] {
  return lines.flatMap((line): FigureLine[] => {
    const name = idleLineName(line);
    return [
      [name, String(line.packages), t('inventory.mis.export.packages')],
      [name, line.quantity.value, unitSymbol(line.quantity.unit)],
      [name, String(line.idleDays), t('inventory.mis.export.idleDays')],
    ];
  });
}

function monthLines(t: Messages, accuracy: CountAccuracy | null): FigureLine[] {
  const months = accuracy === null ? [] : monthAccuracies(accuracy);
  return months.map(({ monthStartsOn, percent }) => [
    monthText(monthStartsOn),
    percent ?? NO_FIGURE,
    PERCENT,
  ]);
}

interface ExportedPart<Value> {
  readonly section: MessageKey;
  readonly part: HealthPart<Value>;
  readonly figuresOf: (t: Messages, value: Value) => FigureLine[];
}

/** The lines of one part under its section. A part that failed says so. */
function linesOf<Value>(
  t: Messages,
  { section, part, figuresOf }: ExportedPart<Value>,
): string[][] {
  // Nothing is exported while a part still loads, so a part without figures has failed.
  return part.read.kind === 'ready'
    ? figuresOf(t, part.read.value).map((line) => [t(section), ...line])
    : [[t(section), t('inventory.mis.export.failed')]];
}

/** The figures on the page as a file for a spreadsheet: what they cover, then one line for each. */
export function stockHealthCsv(
  t: Messages,
  { branchName, businessDate, health }: StockHealthExport,
): string {
  const { stockAge, idleStock, zoneFill, stockMeasures, countAccuracy, canSeeCounts } = health;
  const lines = [
    [t('inventory.mis.export.branch'), branchName],
    [t('inventory.mis.export.businessDate'), businessDate],
    [],
    [
      t('inventory.mis.export.section'),
      t('inventory.mis.export.measure'),
      t('inventory.mis.export.value'),
      t('inventory.mis.export.unit'),
    ],
    ...linesOf(t, { section: tilesSection, part: stockAge, figuresOf: ageTileLines }),
    ...linesOf(t, { section: tilesSection, part: idleStock, figuresOf: idleTileLines }),
    ...(canSeeCounts
      ? linesOf(t, { section: tilesSection, part: countAccuracy, figuresOf: accuracyTileLines })
      : []),
    ...linesOf(t, { section: tilesSection, part: zoneFill, figuresOf: spaceTileLines }),
    ...linesOf(t, { section: tilesSection, part: stockMeasures, figuresOf: heldTileLines }),
    ...linesOf(t, { section: 'inventory.mis.age.title', part: stockAge, figuresOf: bandLines }),
    ...linesOf(t, { section: 'inventory.mis.zone.title', part: zoneFill, figuresOf: zoneLines }),
    ...linesOf(t, {
      section: 'inventory.mis.idle.title',
      part: idleStock,
      figuresOf: idleStockLines,
    }),
    ...(canSeeCounts
      ? linesOf(t, {
          section: 'inventory.mis.accuracy.title',
          part: countAccuracy,
          figuresOf: monthLines,
        })
      : []),
  ];
  return toCsv(undefined, lines, { byteOrderMark: true });
}
