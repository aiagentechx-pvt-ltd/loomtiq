import { useState } from 'react';
import type { InspectionRun } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';
import { unitVerdict } from './decision-header-facts';

/** Why no further units can be asked for, as the server would refuse it. */
export type InspectMoreBlock = 'not_finished' | 'all_inspected' | 'second_person_needed';

export const inspectMoreBlockWords = {
  not_finished: 'quality.disposition.inspectMore.blocked.notFinished',
  all_inspected: 'quality.disposition.inspectMore.blocked.allInspected',
  second_person_needed: 'quality.disposition.inspectMore.blocked.secondPerson',
} as const satisfies Record<InspectMoreBlock, MessageKey>;

/** How many units have no result in any round. */
export function unitsLeft(run: InspectionRun | null): number {
  const units = run?.units ?? [];
  return units.filter((unit) => unitVerdict(unit) === null && unit.state !== 'finished').length;
}

/** The reason the choice is turned off, or null. The server stays the final word. */
export function inspectMoreBlock(
  run: InspectionRun | null,
  canApprove: boolean,
): InspectMoreBlock | null {
  if (run?.state !== 'finished') return 'not_finished';
  if (unitsLeft(run) === 0) return 'all_inspected';
  return run.lotResult?.verdict === 'fail' && !canApprove ? 'second_person_needed' : null;
}

/** How many further units to ask for, as the inspector types it, and what limits it. */
export interface InspectMore {
  block: InspectMoreBlock | null;
  unitsLeft: number;
  /** Null while nothing is typed. */
  furtherUnits: number | null;
  setFurtherUnits: (count: number | null) => void;
}

export function useInspectMore(run: InspectionRun | null, canApprove: boolean): InspectMore {
  const [furtherUnits, setFurtherUnits] = useState<number | null>(null);
  return {
    block: inspectMoreBlock(run, canApprove),
    unitsLeft: unitsLeft(run),
    furtherUnits,
    setFurtherUnits,
  };
}

/** The number to send, or null when it is not a whole number from 1 to the units left. */
export function validFurtherUnits({
  furtherUnits,
  unitsLeft: maximum,
}: Pick<InspectMore, 'furtherUnits' | 'unitsLeft'>): number | null {
  if (furtherUnits === null || !Number.isInteger(furtherUnits)) return null;
  return furtherUnits >= 1 && furtherUnits <= maximum ? furtherUnits : null;
}
