import { formatDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import type { InspectionRun, InspectionUnitView, Score, WorklistRow } from '@loomtiq/contracts';
import { formatPlainDate, quantityText, amountWithUnit } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';

const SUBTITLE_SEPARATOR = ' · ';

const DECISION_NEEDED_STATES: readonly WorklistRow['state'][] = ['ready', 'awaiting_decision'];

/** Whether the request is waiting for the inspector's decision. */
export function isDecisionNeeded(state: WorklistRow['state']): boolean {
  return DECISION_NEEDED_STATES.includes(state);
}

export interface DecisionSubtitleText {
  /** The words for a deadline, given the date as it is shown. */
  due: (date: string) => string;
  /** The words for where the lot sits. */
  at: (place: { code: string; name: string }) => string;
  /** The words for how many handling units the request covers. */
  units: (count: number) => string;
}

/** The request's facts for the header line; a fact the request does not have is left out. */
export function decisionSubtitle(row: WorklistRow, text: DecisionSubtitleText): string {
  const parts = [
    row.number,
    row.supplier === null ? '' : `${row.supplier.code} ${row.supplier.name}`,
    `${row.item.code} ${row.item.name}`,
    row.variant === null ? '' : row.variant.label,
    quantityText(row.lot.quantity),
    row.dueDate === null ? '' : text.due(formatPlainDate(row.dueDate)),
    row.place ? text.at(row.place) : '',
    row.unitCount === undefined ? '' : text.units(row.unitCount),
  ];
  return parts.filter((part) => part !== '').join(SUBTITLE_SEPARATOR);
}

/** "Decision needed" while the request waits for the inspector; otherwise the state's own word. */
export function decisionStateKey(state: WorklistRow['state']): MessageKey {
  return isDecisionNeeded(state) ? 'quality.disposition.decisionNeeded' : `quality.state.${state}`;
}

/** Language of the digit grouping until the branch language is available to screens. */
const DISPLAY_LOCALE = 'en';

/** The verdict on a unit: of this round once the unit is finished, or of the earlier round that judged it. Null while it has none. */
export function unitVerdict(
  unit: Pick<InspectionUnitView, 'score' | 'scoreIsLive' | 'earlierResult'>,
): Score['verdict'] | null {
  const { score, scoreIsLive, earlierResult } = unit;
  const result = scoreIsLive ? null : score;
  return (result ?? earlierResult)?.verdict ?? null;
}

export function isFailedUnit(unit: InspectionUnitView): boolean {
  return unitVerdict(unit) === 'fail';
}

/** The units whose own result is a fail. */
export function failedUnits(run: InspectionRun): InspectionUnitView[] {
  return run.units.filter(isFailedUnit);
}

/** The units the results table lists: every unit, or under a plan only those with a result, because the rest was not asked for. */
export function listedUnits({ sample, round, units }: InspectionRun): InspectionUnitView[] {
  const isEveryUnitAsked = (sample === null || sample.skipped) && round === 1;
  return isEveryUnitAsked ? units : units.filter((unit) => unitVerdict(unit) !== null);
}

/** How many units have a finished result, of this round or an earlier one: the lot result's count once it exists. */
export function unitsInspected(run: InspectionRun): number {
  const hasResult = (unit: InspectionUnitView) =>
    unit.state === 'finished' || unit.earlierResult !== null;
  return run.lotResult?.unitsInspected ?? run.units.filter(hasResult).length;
}

/** A measure as the standard shows it: its decimals, then its unit when it has one. */
export function measureText(measure: Score['measures'][number]): string {
  const figure = formatDecimal(measure.value, DISPLAY_LOCALE, measure.decimals);
  return measure.unit === null ? figure : amountWithUnit(figure, measure.unit);
}

/** A limit as it was set, without the zeros the store adds: 40, or 28.5. */
export function limitText(limit: string): string {
  return plainString(parseDecimal(limit));
}

export interface UninspectedCounts {
  /** Units inspected that the table does not list. */
  moreInspected: number;
  /** Units of the request that are not inspected yet. */
  notInspected: number;
}

/** What the table leaves out: from the units listed, the run's inspected count and the request's unit count. */
export function uninspectedCounts(
  run: InspectionRun,
  unitCount: number | undefined,
): UninspectedCounts {
  const inspected = unitsInspected(run);
  return {
    moreInspected: Math.max(inspected - run.units.length, 0),
    notInspected: unitCount === undefined ? 0 : Math.max(unitCount - inspected, 0),
  };
}
