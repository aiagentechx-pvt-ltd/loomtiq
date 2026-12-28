import type { InspectionStandard, WorklistRow } from '@loomtiq/contracts';
import type { QualityInspectionApi } from './quality-inspection-api';

/** A standard a start may name. */
export type StartStandard = Pick<InspectionStandard, 'code' | 'label' | 'isDefault'>;

const FIRST_ROUND = 1;

/**
 * The round of a request that asks for further units of a lot, or null for a first inspection. An
 * adjusted lot that is requested again follows a request too, but starts at round 1.
 */
export function furtherRound({ round = FIRST_ROUND }: Pick<WorklistRow, 'round'>): number | null {
  return round > FIRST_ROUND ? round : null;
}

/**
 * The standards a start may name: those of the pack or, in a further round, only the one the
 * earlier round was judged by, because the server refuses another.
 */
export async function standardsToStart(
  api: Pick<QualityInspectionApi, 'setup' | 'run'>,
  row: WorklistRow,
): Promise<readonly StartStandard[]> {
  if (furtherRound(row) === null) return (await api.setup()).standards;
  const earlier = row.previousRequestId ? await api.run(row.previousRequestId) : null;
  if (earlier === null) {
    throw new Error(`The inspection that request ${row.number} follows was not found.`);
  }
  const { code, label } = earlier.standard;
  return [{ code, label, isDefault: true }];
}
