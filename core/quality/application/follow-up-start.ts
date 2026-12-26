import { inspectionErrors, type StartInspectionInput } from '@loomtiq/contracts';
import type { CommandSession } from '@loomtiq/write';
import {
  lotSeed,
  pickUnits,
  readSamplingSnapshot,
  type SamplingSnapshot,
} from '../domain/sampling';
import type { StandardOfInspection } from '../infra/inspection-repository';
import { findEarlierResults, findEarlierRounds } from '../infra/round-queries';
import type { JoiningUnit } from '../infra/sample-repository';
import { CaptureRefusal } from './capture-support';
import { refusalOf } from './field-refusal';
import type { SampleAtStart, UnitToSample } from './sample-at-start';

const EARLIEST_ROUND = 1;

type EarlierSample = Pick<SamplingSnapshot, 'plan' | 'tableRow'>;

/** What a new inspection is judged by, and the sample it starts with. */
export interface InspectionStart {
  readonly standard: StandardOfInspection;
  readonly sample: SampleAtStart | null;
}

export interface UnitOfRound extends UnitToSample {
  readonly stockKeyId: string;
}

function earlierSampleOf(samplingSnapshot: string | null): EarlierSample {
  return samplingSnapshot === null
    ? { plan: null, tableRow: null }
    : readSamplingSnapshot(samplingSnapshot);
}

/**
 * Picks the units the decision asked for from those without a result, by the rule of the earlier
 * plan. They are one group, whatever their lots. With no plan, or a manual one, the inspector picks.
 */
function sampleOfRound(
  requestId: string,
  pool: readonly UnitToSample[],
  { plan, tableRow, round, furtherUnits }: EarlierSample & { round: number; furtherUnits: number },
): SampleAtStart {
  const targetSize = Math.min(furtherUnits, pool.length);
  const selection = plan?.selection ?? 'manual';
  const picked =
    selection === 'manual'
      ? []
      : pickUnits(
          { units: pool, excludedIds: new Set(), selection, seed: lotSeed(requestId, null) },
          targetSize,
        );
  return {
    snapshot: {
      plan,
      round,
      furtherUnits,
      skipped: false,
      lots: [{ lotCode: null, lotSize: pool.length, targetSize }],
      tableRow,
    },
    joining: picked.map(({ id, lotCode }): JoiningUnit => ({
      inspectionUnitId: id,
      origin: 'plan',
      lotCode,
    })),
  };
}

/**
 * How a further inspection of a lot starts: with the standard and the stored parameters of the
 * round before it, because the units of all rounds are judged together. Null when the request does
 * not follow a decision that asked for more units; it then starts like any other.
 */
export async function followUpStart(
  { input, tx }: CommandSession<StartInspectionInput>,
  requestId: string,
  units: readonly UnitOfRound[],
): Promise<InspectionStart | null> {
  const rounds = await findEarlierRounds(tx, requestId);
  const [previous] = rounds;
  if (!previous) {
    return null;
  }
  const { standard, furtherUnits, samplingSnapshot } = previous;
  if (input.standardCode !== standard.standardCode) {
    throw new CaptureRefusal(inspectionErrors.standardFixedByRound, 'standardCode');
  }
  const earlierResults = await findEarlierResults(tx, rounds);
  const pool = units.filter((unit) => !earlierResults.has(unit.stockKeyId));
  if (pool.length === 0) {
    throw refusalOf('requestId', inspectionErrors.noUnits.message);
  }
  const sample = sampleOfRound(requestId, pool, {
    ...earlierSampleOf(samplingSnapshot),
    round: rounds.length + EARLIEST_ROUND,
    furtherUnits,
  });
  return { standard, sample };
}
