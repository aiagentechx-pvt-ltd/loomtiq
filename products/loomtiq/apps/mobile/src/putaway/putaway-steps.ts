import type { PutAwayQueueRow, ScanReference } from '@loomtiq/contracts';
import type { StepState } from '@loomtiq/mobile-ui';

export type HandlingUnitRow = Extract<PutAwayQueueRow, { kind: 'handling_unit' }>;

/** The three steps of one put-away, in order: scan the unit, scan the bin, confirm. */
const PUTAWAY_STEPS = ['scanUnit', 'scanBin', 'confirm'] as const;
type PutawayStep = (typeof PUTAWAY_STEPS)[number];

/** What the worker has scanned so far for the unit being put away. */
export interface PutawayProgress {
  unitScanned: boolean;
  bin: { locationId: string; path: string } | null;
}

export const NOTHING_SCANNED: PutawayProgress = { unitScanned: false, bin: null };

export type ScanVerdict =
  | { kind: 'accepted'; progress: PutawayProgress }
  | { kind: 'refused'; reason: 'wrongUnit' | 'notOneBin' };

export function currentStep({ unitScanned, bin }: PutawayProgress): PutawayStep {
  if (!unitScanned) return 'scanUnit';
  return bin === null ? 'scanBin' : 'confirm';
}

/** A scan names this unit when one of the things it matches is the unit's own id. */
function acceptUnit(
  progress: PutawayProgress,
  unitId: string,
  references: readonly ScanReference[],
): ScanVerdict {
  const named = references.some(
    (reference) => reference.kind === 'handling_unit' && reference.handlingUnitId === unitId,
  );
  return named
    ? { kind: 'accepted', progress: { ...progress, unitScanned: true } }
    : { kind: 'refused', reason: 'wrongUnit' };
}

/** A scan names a bin only when it matches exactly one place. */
function acceptBin(progress: PutawayProgress, references: readonly ScanReference[]): ScanVerdict {
  const places = references.flatMap((reference) =>
    reference.kind === 'location'
      ? [{ locationId: reference.locationId, path: reference.path }]
      : [],
  );
  const [place, another] = places;
  if (place === undefined || another !== undefined) {
    return { kind: 'refused', reason: 'notOneBin' };
  }
  return { kind: 'accepted', progress: { ...progress, bin: place } };
}

/** What a scan means now: the unit first, then the bin; a scan after both replaces the bin. */
export function applyScan(
  progress: PutawayProgress,
  unitId: string,
  references: readonly ScanReference[],
): ScanVerdict {
  return currentStep(progress) === 'scanUnit'
    ? acceptUnit(progress, unitId, references)
    : acceptBin(progress, references);
}

/** The state of each step for the checklist: those before the current one are done. */
export function stepStates(progress: PutawayProgress): Record<PutawayStep, StepState> {
  const current = PUTAWAY_STEPS.indexOf(currentStep(progress));
  const stateOf = (index: number): StepState => {
    if (index < current) return 'done';
    return index === current ? 'current' : 'waiting';
  };
  return { scanUnit: stateOf(0), scanBin: stateOf(1), confirm: stateOf(2) };
}

/** The units to put away, in queue order; loose stock lines are counted apart. */
export function splitQueue(rows: readonly PutAwayQueueRow[]): {
  units: HandlingUnitRow[];
  looseLines: number;
} {
  const units = rows.filter((row): row is HandlingUnitRow => row.kind === 'handling_unit');
  return { units, looseLines: rows.length - units.length };
}

/** The unit to take now: the first one not skipped, or the first of all once every one was skipped. */
export function unitToTake(
  units: readonly HandlingUnitRow[],
  skipped: ReadonlySet<string>,
): { unit: HandlingUnitRow; position: number } | undefined {
  const index = Math.max(
    units.findIndex((unit) => !skipped.has(unit.handlingUnit.id)),
    0,
  );
  const unit = units[index];
  return unit === undefined ? undefined : { unit, position: index + 1 };
}

/** The skipped set after skipping one more; once every unit was skipped the round starts again. */
export function skipUnit(
  skipped: ReadonlySet<string>,
  unitId: string,
  unitCount: number,
): ReadonlySet<string> {
  const next = new Set(skipped).add(unitId);
  return next.size >= unitCount ? new Set() : next;
}
