import type { AllocationBoardRow } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import {
  quantityText,
  type ChartLegendItem,
  type StackedMeterSegment,
  type SwatchTone,
} from '@loomtiq/ui/form';
import type { translate } from '@loomtiq/ui/shell';

type Translate = typeof translate;

const WHOLE = 100;

/** The four parts of a need, in bar order, each with the tone the bar and its legend share. */
const coverageParts = [
  { part: 'allocated', tone: 'indigo' },
  { part: 'availableToAllocate', tone: 'teal' },
  { part: 'waitingOnInspection', tone: 'neutral' },
  { part: 'gap', tone: 'rose' },
] as const satisfies readonly {
  part: 'allocated' | 'availableToAllocate' | 'waitingOnInspection' | 'gap';
  tone: SwatchTone;
}[];

const meterKeys = {
  allocated: 'inventory.allocation.meter.allocated',
  availableToAllocate: 'inventory.allocation.meter.available',
  waitingOnInspection: 'inventory.allocation.meter.waiting',
  gap: 'inventory.allocation.meter.gap',
} as const;

const legendKeys = {
  allocated: 'inventory.allocation.legend.allocated',
  availableToAllocate: 'inventory.allocation.legend.available',
  waitingOnInspection: 'inventory.allocation.legend.waiting',
  gap: 'inventory.allocation.legend.gap',
} as const;

/** Whole percent of the need, rounded down so the four parts never sum over 100. */
export function percentOfNeed(part: string, need: string): number {
  const needed = parseDecimal(need);
  if (needed.isZero()) {
    return 0;
  }
  return parseDecimal(part).times(WHOLE).dividedBy(needed).floor().toNumber();
}

/** The parts of the row's need that are not zero, named in words with their quantity. */
export function meterSegments(
  row: AllocationBoardRow,
  t: Translate,
): readonly StackedMeterSegment[] {
  return coverageParts
    .filter(({ part }) => !parseDecimal(row[part].value).isZero())
    .map(({ part, tone }) => ({
      tone,
      label: t(meterKeys[part], { quantity: quantityText(row[part]) }),
      percent: percentOfNeed(row[part].value, row.need.value),
    }));
}

/** One entry for each part, in the tone of its bar segment. */
export function coverageLegendItems(t: Translate): readonly ChartLegendItem[] {
  return coverageParts.map(({ part, tone }) => ({
    label: t(legendKeys[part]),
    swatch: { tone },
  }));
}
