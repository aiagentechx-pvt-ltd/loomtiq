import type { InspectionRun, InspectionSample } from '@loomtiq/contracts';
import { readSamplingSnapshot } from '../domain/sampling';
import type { SampleRow } from '../infra/sample-repository';
import type { QualityPorts } from './ports';
import { currentSample, targetLots, type InspectedUnit } from './sample-progress';

type SampleFields = Pick<InspectionRun['units'][number], 'sampleOrigin' | 'removal'>;

/** The sample of a run: its sizes and progress, and what each unit shows of it. */
export interface SampleView {
  /** Null for an inspection with no plan. */
  readonly sample: InspectionSample | null;
  readonly fieldsOf: (unitId: string) => SampleFields;
}

interface StoredSample {
  readonly samplingSnapshot: string | null;
  readonly units: readonly InspectedUnit[];
  readonly rows: readonly SampleRow[];
  readonly hasFailedUnit: boolean;
}

const sumOf = (sizes: readonly number[]) => sizes.reduce((total, size) => total + size, 0);

/** Who took a unit out, when and why, in the pack's words; the code when the pack no longer has it. */
function removalOf(
  { reasonCode, removedByName, recordedAt }: SampleRow,
  defectCatalogue: QualityPorts['defectCatalogue'],
): SampleFields['removal'] {
  if (reasonCode === null || removedByName === null) {
    throw new Error('A unit was taken out of the sample without a reason or a name.');
  }
  const reasons = defectCatalogue?.().unitRemovalReasons ?? [];
  const listed = reasons.find((reason) => reason.code === reasonCode);
  return {
    reasonCode,
    reason: listed?.label ?? reasonCode,
    recordedBy: removedByName,
    recordedAt: recordedAt.toISOString(),
  };
}

function summaryOf(
  { samplingSnapshot, hasFailedUnit }: StoredSample,
  sample: ReturnType<typeof currentSample>,
): InspectionSample | null {
  const snapshot = samplingSnapshot === null ? null : readSamplingSnapshot(samplingSnapshot);
  if (!snapshot?.plan) {
    return null;
  }
  const { plan, skipped } = snapshot;
  const lots = targetLots(snapshot, sample, hasFailedUnit);
  const targetSize = sumOf(lots.map((lot) => lot.targetSize));
  const plannedLots = targetLots(snapshot, sample, false);
  return {
    method: plan.method,
    basis: plan.basis,
    selection: plan.selection,
    plan,
    targetSize,
    lotSize: sumOf(lots.map((lot) => lot.lotSize)),
    unitsInSample: sample.length,
    unitsFinished: sample.filter((unit) => unit.state === 'finished').length,
    piecesChecked: sumOf(sample.map((unit) => unit.piecesChecked ?? 0)),
    raised: targetSize > sumOf(plannedLots.map((lot) => lot.targetSize)),
    skipped,
    lots: [...lots],
  };
}

/** What a run shows of its sample, from the plan it was started with and the stored rows. */
export function sampleViewOf(
  stored: StoredSample,
  defectCatalogue: QualityPorts['defectCatalogue'],
): SampleView {
  const sample = currentSample(stored.units, stored.rows);
  const originById = new Map(sample.map((unit) => [unit.id, unit.origin]));
  const removalById = new Map(
    stored.rows
      .filter((row) => row.entry === 'taken_out')
      .map((row) => [row.inspectionUnitId, removalOf(row, defectCatalogue)]),
  );
  return {
    sample: summaryOf(stored, sample),
    fieldsOf: (unitId) => ({
      sampleOrigin: originById.get(unitId) ?? null,
      removal: removalById.get(unitId) ?? null,
    }),
  };
}
