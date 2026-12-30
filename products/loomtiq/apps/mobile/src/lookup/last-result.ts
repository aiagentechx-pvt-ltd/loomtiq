import {
  unitLastResultPaths,
  unitLastResultsSchema,
  type UnitLastResult,
  type UnitLastResults,
} from '@loomtiq/contracts';
import { roundDecimal } from '@loomtiq/decimal';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import type { LabelValue } from '@loomtiq/mobile-ui';
import { useRead, type ReadResult } from './use-read';
import { isForbidden } from './use-unit-send';

const NO_VALUE = '—';

type Translate = (key: MessageKey, values?: MessageValues) => string;
export type LastResultRead = ReadResult<UnitLastResults>;

/** How a unit scored in its newest finished inspection, read with each round of its card. */
export function useLastResult(unitCode: string, round: number): LastResultRead {
  const path = `${unitLastResultPaths.lastResults}?handlingUnitCodes=${encodeURIComponent(unitCode)}`;
  return useRead(path, round, unitLastResultsSchema);
}

/** The figures in the words of the standard, the grade beside the first; without figures, the grade or the verdict. */
function resultCells({ measures, grade, verdict }: UnitLastResult, t: Translate): LabelValue[] {
  if (measures.length === 0) {
    const text = grade ?? t(`inspection.capture.verdict.${verdict}`);
    return [{ labelKey: 'floor.lookup.inspection', text }];
  }
  return measures.map(({ label, value, decimals }, index) => {
    const figure = roundDecimal(value, decimals, 'half-up');
    const hasGrade = index === 0 && grade !== null;
    return { labelText: label, text: hasGrade ? `${figure} · ${grade}` : figure };
  });
}

/** The cells of the card for the unit's last inspection. */
export function lastResultCells(read: LastResultRead, t: Translate): LabelValue[] {
  if (read.kind !== 'ready') return [{ labelKey: 'floor.lookup.inspection', text: NO_VALUE }];
  const [result] = read.value.units;
  return result === undefined
    ? [{ labelKey: 'floor.lookup.inspection', text: t('floor.lookup.result.none') }]
    : resultCells(result, t);
}

/** Why the card has no result to show, or nothing when the read answered. */
export function lastResultProblem(read: LastResultRead): MessageKey | undefined {
  if (read.kind !== 'failed') return undefined;
  return isForbidden(read.error) ? 'floor.lookup.result.forbidden' : 'floor.lookup.result.failed';
}
