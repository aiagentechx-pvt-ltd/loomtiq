import { parseDecimal } from '@loomtiq/decimal';
import { quantityText, type StackedMeterSegment } from '@loomtiq/ui/form';
import { percentOfNeed } from './allocation-coverage';
import type { StateTile } from './state-tiles';

/** The states that hold one unit, drawn as parts of that unit's total. */
export interface UnitMeter {
  unit: string;
  segments: readonly StackedMeterSegment[];
}

/**
 * One meter for each unit, in the order the tiles first name it. Units are never added together
 * (rule 3), so a state held in two units is a part of both meters. A part is a whole percent of
 * its unit's total, rounded down, so the parts never sum over 100.
 */
export function stateMetersOf(tiles: readonly StateTile[]): UnitMeter[] {
  const units = new Set(tiles.flatMap(({ quantities }) => quantities.map(({ unit }) => unit)));
  return [...units].map((unit) => {
    const parts = tiles.flatMap((tile) => {
      const quantity = tile.quantities.find((held) => held.unit === unit);
      return quantity ? [{ tile, quantity }] : [];
    });
    const total = parts
      .reduce((sum, { quantity }) => sum.plus(parseDecimal(quantity.value)), parseDecimal('0'))
      .toFixed();
    return {
      unit,
      segments: parts.map(({ tile, quantity }) => ({
        tone: tile.tone ?? 'neutral',
        label: tile.label,
        value: quantityText(quantity),
        percent: percentOfNeed(quantity.value, total),
      })),
    };
  });
}
