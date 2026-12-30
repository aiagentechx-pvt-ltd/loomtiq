import type { InspectionStandard } from '@loomtiq/contracts';
import { labelWithUnit } from '@loomtiq/ui/form';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';

type Translate = ReturnType<typeof useMessages>;

/** What each scoring method does, in words, by the method's key. */
const methodWords: ReadonlyMap<string, MessageKey> = new Map([
  ['acceptance_count', 'quality.standards.method.acceptance_count'],
  ['characteristic_limits', 'quality.standards.method.characteristic_limits'],
  ['four_point', 'quality.standards.method.four_point'],
]);

/** The limits a tenant may set, by the code the scoring method gives them. */
const limitWords: ReadonlyMap<string, MessageKey> = new Map([
  ['unit_pass', 'quality.standards.limit.unit_pass'],
  ['unit_tolerance', 'quality.standards.limit.unit_tolerance'],
  ['lot_average', 'quality.standards.limit.lot_average'],
]);

/** The scoring method in words, or its key while the catalogue does not know it. */
export function methodText(standard: InspectionStandard, t: Translate): string {
  const words = methodWords.get(standard.scoringMethodKey);
  return words === undefined ? standard.scoringMethodKey : t(words);
}

/** The limit in words, or its code while the catalogue does not know it. */
export function limitLabel(standard: InspectionStandard, limitCode: string, t: Translate): string {
  const words = limitWords.get(limitCode);
  return words === undefined ? limitCode : t(words, { unit: standard.unitLabel });
}

/** Every test with its unit, in the pack's order. */
export function testTexts(standard: InspectionStandard): string[] {
  return standard.characteristics.map(({ label, unit }) => labelWithUnit(label, unit));
}

/** Whether the typed text is in the standard's name, its tests or its scoring method. */
export function isSearchedStandard(
  standard: InspectionStandard,
  search: string,
  t: Translate,
): boolean {
  const needle = search.trim().toLowerCase();
  return [standard.label, ...testTexts(standard), methodText(standard, t)].some((text) =>
    text.toLowerCase().includes(needle),
  );
}
