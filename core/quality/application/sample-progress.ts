import type { SampleOrigin } from '@loomtiq/contracts';
import { raisedSampleSize, type SamplingSnapshot } from '../domain/sampling';
import type { SampleRow } from '../infra/sample-repository';

const FIRST_ROUND = 1;

type SampledLot = SamplingSnapshot['lots'][number];

/** A unit of an inspection, whether or not it is in the sample. */
interface InspectedUnit {
  readonly id: string;
  readonly label: string;
  readonly state: string;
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
function targetLots(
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

/** The lots that lack finished units of the inspector's own choice, each with how many it has. */
function shortLots(sample: readonly SampleUnit[], lots: readonly SampledLot[]): string[] {
  const chosen = sample.filter((unit) => unit.origin !== 'flag' && isFinished(unit));
  return lots.flatMap(({ lotCode, targetSize }) => {
    const finishedCount = chosen.filter((unit) => unit.lotCode === lotCode).length;
    const progress = `${finishedCount} of ${targetSize}`;
    const named = lotCode === null ? progress : `${lotCode}: ${progress}`;
    return finishedCount < targetSize ? [named] : [];
  });
}

/**
 * What the sample still needs before its inspection can finish: the labels of its open units or,
 * where the inspector picks, how many units are finished of how many. Empty when nothing is missing.
 */
export function missingFromSample(
  snapshot: SamplingSnapshot,
  sample: readonly SampleUnit[],
  hasFailedUnit: boolean,
): string[] {
  const { plan, furtherUnits } = snapshot;
  if (plan && plan.selection !== 'manual') {
    return unfinishedLabels(sample);
  }
  if (furtherUnits !== null) {
    const finishedCount = sample.filter(isFinished).length;
    return finishedCount < furtherUnits ? [`${finishedCount} of ${furtherUnits}`] : [];
  }
  const flagged = sample.filter((unit) => unit.origin === 'flag');
  return [
    ...unfinishedLabels(flagged),
    ...shortLots(sample, targetLots(snapshot, sample, hasFailedUnit)),
  ];
}
