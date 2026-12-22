import { useState } from 'react';
import type { DecideDispositionInput, InspectionRun } from '@loomtiq/contracts';

/** Why Partial release cannot be chosen: there is no run, or a failed unit has no stock key to reject alone. */
export type PartialBlock = 'no_results' | 'unit_without_key';

type RunUnit = InspectionRun['units'][number];

export function isFailedUnit(unit: RunUnit): boolean {
  return unit.score?.verdict === 'fail';
}

/** The reason Partial release is turned off, or null. The server stays the final word. */
export function partialBlock(run: InspectionRun | null): PartialBlock | null {
  if (run === null) return 'no_results';
  return run.units.some((unit) => isFailedUnit(unit) && unit.stockKeyId === null)
    ? 'unit_without_key'
    : null;
}

/** The stock keys that are rejected: every failed unit, locked, and the ones the user also ticked. */
export function rejectedStockKeys(
  run: InspectionRun | null,
  ticked: readonly string[],
): readonly string[] {
  const failed = (run?.units ?? []).flatMap((unit) =>
    isFailedUnit(unit) && unit.stockKeyId !== null ? [unit.stockKeyId] : [],
  );
  return [...new Set([...failed, ...ticked])].sort();
}

/** One `reject` per rejected stock key; the units left out are released by the decision's own action. */
export function rejectActions(
  stockKeyIds: readonly string[],
): DecideDispositionInput['unitActions'] {
  return stockKeyIds.map((stockKeyId) => ({ stockKeyId, action: 'reject' }));
}

/** One intent per choice and per set of rejected units, so a changed selection never reuses a command id. */
export function decisionIntentKey(choice: string, stockKeyIds: readonly string[]): string {
  return [choice, ...stockKeyIds].join('|');
}

/** The units the user ticked on top of the locked failed ones, and the rejected set that results. */
export function usePartialRelease(run: InspectionRun | null) {
  const [ticked, setTicked] = useState<readonly string[]>([]);
  return {
    block: partialBlock(run),
    rejectedStockKeys: rejectedStockKeys(run, ticked),
    toggleReject(stockKeyId: string, isRejected: boolean) {
      setTicked((earlier) =>
        isRejected ? [...earlier, stockKeyId] : earlier.filter((key) => key !== stockKeyId),
      );
    },
  };
}
