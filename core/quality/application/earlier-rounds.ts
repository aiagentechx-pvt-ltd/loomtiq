import type { AppDatabase } from '@loomtiq/db';
import { readSamplingSnapshot } from '../domain/sampling';
import { findEarlierRounds, type EarlierRound } from '../infra/round-queries';

const FIRST_ROUND = 1;

/** The inspection of a request, with the sampling plan it stored at its start. */
export interface InspectionOfRound {
  readonly requestId: string;
  readonly samplingSnapshot: string | null;
}

/** The rounds before an inspection, newest first. A first inspection has none, and takes no statement. */
export async function earlierRoundsOf(
  tx: AppDatabase,
  { requestId, samplingSnapshot }: InspectionOfRound,
): Promise<readonly EarlierRound[]> {
  if (samplingSnapshot === null || readSamplingSnapshot(samplingSnapshot).round === FIRST_ROUND) {
    return [];
  }
  return findEarlierRounds(tx, requestId);
}
