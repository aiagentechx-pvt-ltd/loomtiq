import {
  stockHealthLimits,
  type CountAccuracy,
  type IdleStock,
  type IdleStockLine,
  type StockAge,
  type ZoneFill,
} from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { formatPlainDate } from '@loomtiq/ui/form';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';

/** The figures of the stock health page as text, so that the page and its file show the same ones. */

const TENTHS_OF_PERCENT_PER_WHOLE = 1000;
const TENTHS_PER_PERCENT = 10;
const NAME_SEPARATOR = ' · ';

type Messages = ReturnType<typeof useMessages>;
export type ZoneRow = ZoneFill['zones'][number];

/** The part in tenths of a percent of the whole. Null when there is no whole to measure. */
function tenthsOfPercent(part: number, whole: number): number | null {
  return whole === 0 ? null : Math.round((part * TENTHS_OF_PERCENT_PER_WHOLE) / whole);
}

/** "9.4" for 94 tenths. */
function tenthsText(tenths: number): string {
  return (tenths / TENTHS_PER_PERCENT).toFixed(1);
}

/** The part as a percentage of the whole, such as "9.4". Null when there is no whole to measure. */
export function percentText(part: number, whole: number): string | null {
  const tenths = tenthsOfPercent(part, whole);
  return tenths === null ? null : tenthsText(tenths);
}

/** "4,820": thousands are grouped, so that a large count reads at a glance. */
export function countText(count: number): string {
  return count.toLocaleString('en-US');
}

/** "Jul 2026" for the first day of that month. */
export function monthText(monthStartsOn: string): string {
  // The kit has no month format. Its plain date reads "1 Jul 2026", so the day is dropped.
  const [, month, year] = formatPlainDate(monthStartsOn).split(' ');
  return `${month} ${year}`;
}

/** The packages past the last day before stock counts as old. Null when the pack sets no such day. */
export function oldPackages({ bands, oldAfterDays }: StockAge): number | null {
  if (bands === null || oldAfterDays === null) {
    return null;
  }
  return bands
    .filter(({ firstDay }) => firstDay > oldAfterDays)
    .reduce((total, { packages }) => total + packages, 0);
}

export interface SpaceUse {
  /** Of the capacity of all the places that have one. */
  readonly percent: string;
  readonly fullestZone: ZoneRow;
}

/** Null when no place has a capacity. */
export function spaceUse({ zones }: ZoneFill): SpaceUse | null {
  const limited = zones.flatMap((row) =>
    row.capacityUnits === null || row.sharePercent === null
      ? []
      : [{ row, capacityUnits: row.capacityUnits, share: parseDecimal(row.sharePercent) }],
  );
  const fullest = [...limited].sort((first, second) => second.share.comparedTo(first.share))[0];
  const units = limited.reduce((total, { row }) => total + row.units, 0);
  const capacityUnits = limited.reduce((total, zone) => total + zone.capacityUnits, 0);
  const percent = percentText(units, capacityUnits);
  if (fullest === undefined || percent === null) {
    return null;
  }
  return { percent, fullestZone: fullest.row };
}

export interface MonthAccuracy {
  readonly monthStartsOn: string;
  /** Null when no line was counted. */
  readonly percent: string | null;
}

export function monthAccuracies({ months }: CountAccuracy): MonthAccuracy[] {
  return months.map(({ monthStartsOn, accuracy }) => ({
    monthStartsOn,
    percent: accuracy && percentText(accuracy.matchedLines, accuracy.countedLines),
  }));
}

export interface LatestAccuracy {
  readonly monthStartsOn: string;
  readonly percent: string;
  /** From the counted month before, in points. Null when there is none. */
  readonly change: { readonly direction: 'up' | 'down' | 'same'; readonly points: string } | null;
}

/** The last month with a count, as the shown percentages have it. Null when no month has one. */
export function latestAccuracy(accuracy: CountAccuracy): LatestAccuracy | null {
  const counted = accuracy.months.flatMap(({ monthStartsOn, accuracy: lines }) => {
    const tenths = lines && tenthsOfPercent(lines.matchedLines, lines.countedLines);
    return tenths === null ? [] : [{ monthStartsOn, tenths }];
  });
  const latest = counted.at(-1);
  const before = counted.at(-2);
  if (latest === undefined) {
    return null;
  }
  return {
    monthStartsOn: latest.monthStartsOn,
    percent: tenthsText(latest.tenths),
    change: before === undefined ? null : changeOf(latest.tenths - before.tenths),
  };
}

function changeOf(tenths: number): LatestAccuracy['change'] {
  const points = tenthsText(Math.abs(tenths));
  if (tenths === 0) {
    return { direction: 'same', points };
  }
  return { direction: tenths > 0 ? 'up' : 'down', points };
}

/** "FAB-TWL-02 Twill · Navy · L-2190", without the parts the line does not have. */
export function idleLineName({ item, variant, lotCode }: IdleStockLine): string {
  return [`${item.code} ${item.name}`, variant?.label, lotCode]
    .filter((part) => part !== null && part !== undefined)
    .join(NAME_SEPARATOR);
}

/** The storage places that no zone's share counts. */
export function placesNotCounted({ zones }: ZoneFill): number {
  return zones.reduce((total, zone) => total + zone.placesWithoutCapacity, 0);
}

export function placesNotCountedText(t: Messages, count: number): string {
  const key =
    count === 1 ? 'inventory.mis.zone.notCounted.one' : 'inventory.mis.zone.notCounted.other';
  return t(key, { count: countText(count) });
}

/** What a card and the file say when there is nothing to list. Null when there is something. */
export function ageEmptyKey({ packages, bands }: StockAge): MessageKey | null {
  if (packages === 0) {
    return 'inventory.mis.noStock';
  }
  return bands === null ? 'inventory.mis.age.noBands' : null;
}

export function zoneEmptyKey({ zones }: ZoneFill): MessageKey | null {
  return zones.length === 0 ? 'inventory.mis.zone.empty' : null;
}

/**
 * The days that stock counts as idle after. Null when the pack offers none, also when an address
 * names some: all stock then counts as idle, and a list of it would call new goods dead stock.
 */
export function offeredIdleDays({ days, dayChoices }: IdleStock): number | null {
  return dayChoices.length === 0 ? null : days;
}

/** How many items wait, beside the few lines that are listed. */
export function idleNoteText(t: Messages, { items }: IdleStock): string {
  return t('inventory.mis.idle.note', {
    max: stockHealthLimits.idleLinesMax,
    count: countText(items),
  });
}

export function idleEmptyKey(idle: IdleStock): MessageKey | null {
  if (offeredIdleDays(idle) === null) {
    return 'inventory.mis.idle.noDays';
  }
  return idle.lines.length === 0 ? 'inventory.mis.idle.empty' : null;
}

export function accuracyEmptyKey(accuracy: CountAccuracy): MessageKey | null {
  return latestAccuracy(accuracy) === null ? 'inventory.mis.accuracy.empty' : null;
}
