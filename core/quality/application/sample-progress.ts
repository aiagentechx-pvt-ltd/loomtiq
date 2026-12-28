import { sampleErrors, type SampleOrigin } from '@loomtiq/contracts';
import { raisedSampleSize, type SamplingSnapshot } from '../domain/sampling';
import type { SampleRow } from '../infra/sample-repository';

const FIRST_ROUND = 1;

type SampledLot = SamplingSnapshot['lots'][number];

/** A unit of an inspection, whether or not it is in the sample. */
export interface InspectedUnit {
  readonly id: string;
  readonly label: string;
  readonly state: string;
  readonly piecesChecked: number | null;
}

/** A unit that joined the sample and was not taken out. */
interface SampleUnit extends InspectedUnit {
  readonly origin: SampleOrigin | null;
  readonly lotCode: string | null;
}

/** The sample as it is now, in the order of the units. */
export function currentSample(
  units: readonly InspectedUnit[],
  rows: readonly SampleRow[],
): SampleUnit[] {
  const takenOutIds = new Set(
    rows.filter((row) => row.entry === 'taken_out').map((row) => row.inspectionUnitId),
  );
  const joinedById = new Map(
    rows.filter((row) => row.entry === 'joined').map((row) => [row.inspectionUnitId, row]),
  );
  return units.flatMap((unit) => {
    const joined = joinedById.get(unit.id);
    return !joined || takenOutIds.has(unit.id)
      ? []
      : [{ ...unit, origin: joined.origin, lotCode: joined.lotCode }];
  });
}

/** How many units of a lot joined by a flag. They come on top of the units the plan asks for. */
function flaggedCount(sample: readonly SampleUnit[], lotCode: string | null): number {
  return sample.filter((unit) => unit.origin === 'flag' && unit.lotCode === lotCode).length;
}

/**
 * The size asked of each lot: the raised one once a unit has failed, when the plan raises. Never more
 * than the units of the lot that are not flagged: with more, a small lot could never be finished.
 */
export function targetLots(
  { plan, lots, round }: SamplingSnapshot,
  sample: readonly SampleUnit[],
  hasFailedUnit: boolean,
): readonly SampledLot[] {
  if (!plan || round > FIRST_ROUND) {
    return lots;
  }
  return lots.map((lot) => {
    const { lotCode, lotSize, targetSize } = lot;
    const asked = hasFailedUnit ? raisedSampleSize(plan, lotSize, targetSize) : targetSize;
    const reachable = plan.basis === 'units' ? lotSize - flaggedCount(sample, lotCode) : lotSize;
    return { ...lot, targetSize: Math.min(asked, reachable) };
  });
}

const isFinished = (unit: InspectedUnit) => unit.state === 'finished';

function unfinishedLabels(units: readonly SampleUnit[]): string[] {
  return units.filter((unit) => !isFinished(unit)).map((unit) => unit.label);
}

type CountOf = (units: readonly SampleUnit[]) => number;

const unitCount: CountOf = (units) => units.length;
const piecesCount: CountOf = (units) =>
  units.reduce((total, unit) => total + (unit.piecesChecked ?? 0), 0);

/** The lots with less finished than their size, each with how much it has. */
function shortLots(
  finished: readonly SampleUnit[],
  lots: readonly SampledLot[],
  countOf: CountOf,
): string[] {
  return lots.flatMap(({ lotCode, targetSize }) => {
    const finishedCount = countOf(finished.filter((unit) => unit.lotCode === lotCode));
    const progress = `${finishedCount} of ${targetSize}`;
    const named = lotCode === null ? progress : `${lotCode}: ${progress}`;
    return finishedCount < targetSize ? [named] : [];
  });
}

/** What a sample still needs: the refusal of the contract, and the labels or counts it names. */
export interface MissingFromSample {
  readonly error: typeof sampleErrors.sampleNotFinished | typeof sampleErrors.samplePiecesShort;
  readonly named: readonly string[];
}

/**
 * What the sample still needs before its inspection can finish: its open units or, where the
 * inspector picks, how many units or pieces are done of how many. Names nothing when it is finished.
 */
export function missingFromSample(
  snapshot: SamplingSnapshot,
  sample: readonly SampleUnit[],
  hasFailedUnit: boolean,
): MissingFromSample {
  const { plan, round } = snapshot;
  const lots = targetLots(snapshot, sample, hasFailedUnit);
  const error = sampleErrors.sampleNotFinished;
  if (plan && plan.selection !== 'manual') {
    return { error, named: unfinishedLabels(sample) };
  }
  const finished = sample.filter(isFinished);
  // A further round has one target for all lots, so its units are not counted lot by lot.
  if (round > FIRST_ROUND) {
    const target = lots.reduce((total, lot) => total + lot.targetSize, 0);
    const isShort = finished.length < target;
    return { error, named: isShort ? [`${finished.length} of ${target}`] : [] };
  }
  const openFlagged = unfinishedLabels(sample.filter((unit) => unit.origin === 'flag'));
  if (plan?.basis !== 'pieces') {
    const chosen = finished.filter((unit) => unit.origin !== 'flag');
    return { error, named: [...openFlagged, ...shortLots(chosen, lots, unitCount)] };
  }
  return openFlagged.length > 0
    ? { error, named: openFlagged }
    : { error: sampleErrors.samplePiecesShort, named: shortLots(finished, lots, piecesCount) };
}
