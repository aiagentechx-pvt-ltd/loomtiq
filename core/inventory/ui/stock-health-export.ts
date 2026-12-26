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
  accuracyEmptyKey,
  ageEmptyKey,
  idleEmptyKey,
  idleLineName,
  idleNoteText,
  latestAccuracy,
  monthAccuracies,
  monthText,
  offeredIdleDays,
  oldPackages,
  percentText,
  placesNotCounted,
  placesNotCountedText,
  spaceUse,
  zoneEmptyKey,
} from './stock-health-figures';
import type { HealthPart, StockHealth } from './use-stock-health';

type Messages = ReturnType<typeof useMessages>;
/** Measure, value and unit. Every number is a plain decimal, and its unit stands beside it. */
type FigureLine = readonly [measure: string, value: string, unit: string];

const PERCENT = '%';
/** Nothing to measure, never 0. */
const NO_FIGURE = '';
const NO_UNIT = '';

export interface StockHealthExport {
  readonly branchName: string;
  readonly businessDate: string;
  readonly health: StockHealth;
}

/** Words of the page that stand without a figure. */
function noteLine(words: string): FigureLine {
  return [words, NO_FIGURE, NO_UNIT];
}

/** A measure without a figure, with the reason that the page gives. */
function reasonLine(measure: string, reason: string): FigureLine {
  return [measure, reason, NO_UNIT];
}

function stockTileLines(t: Messages, { packages, quantities }: StockAge): FigureLine[] {
  return [
    [t('inventory.mis.tile.packages'), String(packages), t('inventory.mis.export.packages')],
    ...quantities.map(({ value, unit }): FigureLine => [
      t('inventory.mis.export.quantity'),
      value,
      unitSymbol(unit),
    ]),
  ];
}

function oldTileLines(t: Messages, age: StockAge): FigureLine[] {
  const packages = oldPackages(age);
  if (age.oldAfterDays === null || packages === null) {
    return [reasonLine(t('inventory.mis.tile.old'), t('inventory.mis.tile.noDays'))];
  }
  const label = t('inventory.mis.tile.olderThan', { days: age.oldAfterDays });
  const share = percentText(packages, age.packages);
  if (share === null) {
    return [reasonLine(label, t('inventory.mis.noStock'))];
  }
  return [
    [label, share, PERCENT],
    [label, String(packages), t('inventory.mis.export.packages')],
  ];
}

function idleTileLines(t: Messages, idle: IdleStock): FigureLine[] {
  const days = offeredIdleDays(idle);
  if (days === null) {
    return [reasonLine(t('inventory.mis.tile.idle'), t('inventory.mis.tile.noDays'))];
  }
  const label = t('inventory.mis.tile.idleFor', { days });
  return [
    [label, String(idle.packages), t('inventory.mis.export.packages')],
    [label, String(idle.items), t('inventory.mis.export.items')],
  ];
}

function accuracyTileLines(t: Messages, accuracy: CountAccuracy): FigureLine[] {
  const label = t('inventory.mis.tile.accuracy');
  const latest = latestAccuracy(accuracy);
  if (latest === null) {
    return [reasonLine(label, t('inventory.mis.accuracy.empty'))];
  }
  const { change, percent, monthStartsOn } = latest;
  const figure: FigureLine = [`${label}, ${monthText(monthStartsOn)}`, percent, PERCENT];
  if (change === null) {
    return [figure];
  }
  const signedPoints = change.direction === 'down' ? `-${change.points}` : change.points;
  return [
    figure,
    [t('inventory.mis.export.accuracyChange'), signedPoints, t('inventory.mis.export.points')],
  ];
}

function spaceTileLines(t: Messages, fill: ZoneFill): FigureLine[] {
  const use = spaceUse(fill);
  const label = t('inventory.mis.tile.space');
  if (use === null) {
    return [reasonLine(label, t('inventory.mis.zone.noCapacity'))];
  }
  const zone = use.fullestZone.zone?.label ?? t('inventory.mis.zone.none');
  return [[label, use.percent, PERCENT], noteLine(t('inventory.mis.tile.fullest', { zone }))];
}

function heldTileLines(t: Messages, { heldStockLines, stockLines }: StockMeasures): FigureLine[] {
  const label = t('inventory.mis.tile.held');
  const share = percentText(heldStockLines, stockLines);
  return [share === null ? reasonLine(label, t('inventory.mis.noStock')) : [label, share, PERCENT]];
}

function bandLines(t: Messages, { bands, packages }: StockAge): FigureLine[] {
  return (bands ?? []).map((band) => [
    band.label,
    percentText(band.packages, packages) ?? NO_FIGURE,
    PERCENT,
  ]);
}

function zoneLines(t: Messages, fill: ZoneFill): FigureLine[] {
  const notCounted = placesNotCounted(fill);
  return [
    ...fill.zones.map(({ zone, sharePercent }): FigureLine => [
      zone?.label ?? t('inventory.mis.zone.none'),
      sharePercent ?? t('inventory.mis.zone.noCapacity'),
      sharePercent === null ? NO_UNIT : PERCENT,
    ]),
    ...(notCounted === 0 ? [] : [noteLine(placesNotCountedText(t, notCounted))]),
  ];
}

function idleStockLines(t: Messages, idle: IdleStock): FigureLine[] {
  return [
    ...idle.lines.flatMap((line): FigureLine[] => {
      const name = idleLineName(line);
      return [
        [name, String(line.packages), t('inventory.mis.export.packages')],
        [name, line.quantity.value, unitSymbol(line.quantity.unit)],
        [name, String(line.idleDays), t('inventory.mis.export.idleDays')],
      ];
    }),
    noteLine(idleNoteText(t, idle)),
  ];
}

function monthLines(t: Messages, accuracy: CountAccuracy): FigureLine[] {
  return monthAccuracies(accuracy).map(({ monthStartsOn, percent }) => [
    monthText(monthStartsOn),
    percent ?? NO_FIGURE,
    PERCENT,
  ]);
}

interface ExportedPart<Value> {
  readonly section: MessageKey;
  readonly part: HealthPart<Value>;
  /** Names the tile in the file when its part did not load. A card has its section's name. */
  readonly tile?: MessageKey;
  readonly figuresOf: (t: Messages, value: Value) => FigureLine[];
  /** A card's words when it has nothing to list. */
  readonly emptyKeyOf?: (value: Value) => MessageKey | null;
}

function figureLinesOf<Value>(
  t: Messages,
  { part, tile, figuresOf, emptyKeyOf }: ExportedPart<Value>,
): FigureLine[] {
  // Nothing is exported while a part still loads, so a part without figures has failed.
  if (part.read.kind !== 'ready') {
    const failed = t('inventory.mis.export.failed');
    return [tile === undefined ? noteLine(failed) : reasonLine(t(tile), failed)];
  }
  const emptyKey = emptyKeyOf?.(part.read.value) ?? null;
  return emptyKey === null ? figuresOf(t, part.read.value) : [noteLine(t(emptyKey))];
}

/** The lines of one part, each under the name of its section. */
function linesOf<Value>(t: Messages, exported: ExportedPart<Value>): string[][] {
  return figureLinesOf(t, exported).map((line) => [t(exported.section), ...line]);
}

function tileLines(t: Messages, health: StockHealth): string[][] {
  const { stockAge, idleStock, zoneFill, stockMeasures, countAccuracy } = health;
  const section = 'inventory.mis.export.tiles';
  return [
    ...linesOf(t, {
      section,
      part: stockAge,
      tile: 'inventory.mis.tile.packages',
      figuresOf: stockTileLines,
    }),
    ...linesOf(t, {
      section,
      part: stockAge,
      tile: 'inventory.mis.tile.old',
      figuresOf: oldTileLines,
    }),
    ...linesOf(t, {
      section,
      part: idleStock,
      tile: 'inventory.mis.tile.idle',
      figuresOf: idleTileLines,
    }),
    ...(countAccuracy
      ? linesOf(t, {
          section,
          part: countAccuracy,
          tile: 'inventory.mis.tile.accuracy',
          figuresOf: accuracyTileLines,
        })
      : []),
    ...linesOf(t, {
      section,
      part: zoneFill,
      tile: 'inventory.mis.tile.space',
      figuresOf: spaceTileLines,
    }),
    ...linesOf(t, {
      section,
      part: stockMeasures,
      tile: 'inventory.mis.tile.held',
      figuresOf: heldTileLines,
    }),
  ];
}

function cardLines(t: Messages, health: StockHealth): string[][] {
  const { stockAge, idleStock, zoneFill, countAccuracy } = health;
  return [
    ...linesOf(t, {
      section: 'inventory.mis.age.title',
      part: stockAge,
      figuresOf: bandLines,
      emptyKeyOf: ageEmptyKey,
    }),
    ...linesOf(t, {
      section: 'inventory.mis.zone.title',
      part: zoneFill,
      figuresOf: zoneLines,
      emptyKeyOf: zoneEmptyKey,
    }),
    ...linesOf(t, {
      section: 'inventory.mis.idle.title',
      part: idleStock,
      figuresOf: idleStockLines,
      emptyKeyOf: idleEmptyKey,
    }),
    ...(countAccuracy
      ? linesOf(t, {
          section: 'inventory.mis.accuracy.title',
          part: countAccuracy,
          figuresOf: monthLines,
          emptyKeyOf: accuracyEmptyKey,
        })
      : []),
  ];
}

/** The figures on the page as a file for a spreadsheet: what they cover, then one line for each. */
export function stockHealthCsv(
  t: Messages,
  { branchName, businessDate, health }: StockHealthExport,
): string {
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
    ...tileLines(t, health),
    ...cardLines(t, health),
  ];
  return toCsv(undefined, lines, { byteOrderMark: true });
}
