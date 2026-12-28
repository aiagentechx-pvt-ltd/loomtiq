import type { PutAwayQueueRow, ScanReference } from '@loomtiq/contracts';
import type { StepState } from '@loomtiq/mobile-ui';

export type HandlingUnitRow = Extract<PutAwayQueueRow, { kind: 'handling_unit' }>;

/** The three steps of one put-away, in order: scan the unit, scan the bin, confirm. */
const PUTAWAY_STEPS = ['scanUnit', 'scanBin', 'confirm'] as const;
type PutawayStep = (typeof PUTAWAY_STEPS)[number];

/** A place as a scan names it. */
export interface ScannedPlace {
  locationId: string;
  path: string;
}

/** What the worker has scanned so far for the unit being put away. */
export interface PutawayProgress {
  unitScanned: boolean;
  bin: ScannedPlace | null;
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
export function onlyPlaceIn(references: readonly ScanReference[]): ScannedPlace | undefined {
  const [place, another] = references.flatMap((reference) =>
    reference.kind === 'location'
      ? [{ locationId: reference.locationId, path: reference.path }]
      : [],
  );
  return another === undefined ? place : undefined;
}

/** The place's own code, as on its label: the last part of its path. */
export function placeCode({ path }: ScannedPlace): string {
  return path.split('/').pop() ?? path;
}

function acceptBin(progress: PutawayProgress, references: readonly ScanReference[]): ScanVerdict {
  const bin = onlyPlaceIn(references);
  return bin === undefined
    ? { kind: 'refused', reason: 'notOneBin' }
    : { kind: 'accepted', progress: { ...progress, bin } };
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

/** The skipped units that count now: once every unit present was skipped, the round starts again. */
function skippedThisRound(
  units: readonly HandlingUnitRow[],
  skipped: ReadonlySet<string>,
): ReadonlySet<string> {
  const roundOver = units.every((unit) => skipped.has(unit.handlingUnit.id));
  return roundOver ? new Set() : skipped;
}

/** The unit to take now: the first one not skipped in this round. */
export function unitToTake(
  units: readonly HandlingUnitRow[],
  skipped: ReadonlySet<string>,
): { unit: HandlingUnitRow; position: number } | undefined {
  const thisRound = skippedThisRound(units, skipped);
  const index = units.findIndex((unit) => !thisRound.has(unit.handlingUnit.id));
  const unit = units[index];
  return unit === undefined ? undefined : { unit, position: index + 1 };
}

/** The skipped set after skipping one more: the units now in the queue decide whether the round was over. */
export function skipUnit(
  skipped: ReadonlySet<string>,
  unitId: string,
  units: readonly HandlingUnitRow[],
): ReadonlySet<string> {
  return new Set(skippedThisRound(units, skipped)).add(unitId);
}

/** Whether the scanned bin is another place than the suggested one; with no suggestion there is nothing to differ from. */
export function differsFromSuggestion(
  bin: PutawayProgress['bin'],
  suggestedPlaceId: string | undefined,
): boolean {
  return bin !== null && suggestedPlaceId !== undefined && bin.locationId !== suggestedPlaceId;
}
