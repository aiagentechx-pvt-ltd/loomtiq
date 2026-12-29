import type { InspectionRun, InspectionUnitView, SamplingPlan } from '@loomtiq/contracts';

/** The plan's size on a lot, by its fixed count or its minimum. The server works it out exactly. */
function sampleSize({ fixedCount, minimum }: SamplingPlan, lotSize: number): number {
  return Math.min(fixedCount ?? minimum ?? lotSize, lotSize);
}

/** The sample's figures counted again from its units. */
export function recounted(run: InspectionRun): InspectionRun {
  if (!run.sample) {
    return run;
  }
  const inSample = run.units.filter((unit) => unit.sampleOrigin !== null);
  return {
    ...run,
    sample: {
      ...run.sample,
      unitsInSample: inSample.length,
      unitsFinished: inSample.filter((unit) => unit.state === 'finished').length,
    },
  };
}

/** A started run with its first units in the sample. Without a plan the run has no sample. */
export function withSample(run: InspectionRun, plan: SamplingPlan | null): InspectionRun {
  if (!plan) {
    return run;
  }
  const lotSize = run.units.length;
  const targetSize = sampleSize(plan, lotSize);
  const units = run.units.map((unit, index) =>
    index < targetSize ? { ...unit, sampleOrigin: 'plan' as const } : unit,
  );
  const { method, basis, selection } = plan;
  return recounted({
    ...run,
    units,
    sample: {
      method,
      basis,
      selection,
      plan,
      targetSize,
      lotSize,
      unitsInSample: 0,
      unitsFinished: 0,
      piecesChecked: 0,
      raised: false,
      skipped: false,
      lots: [{ lotCode: null, lotSize, targetSize }],
    },
  });
}

/** Working on a unit outside the sample adds it, as the server does. */
export function joinedByWork(run: InspectionRun, unit: InspectionUnitView): InspectionUnitView {
  return run.sample && unit.sampleOrigin === null ? { ...unit, sampleOrigin: 'inspector' } : unit;
}

/** The run without one unit in its sample. The next unit takes the place of one the plan picked. */
export function withoutUnit(
  run: InspectionRun,
  unitId: string,
  removal: NonNullable<InspectionUnitView['removal']>,
): { run: InspectionRun; replacementUnitId: string | null } {
  const taken = run.units.find((unit) => unit.inspectionUnitId === unitId);
  const next =
    taken?.sampleOrigin === 'plan'
      ? run.units.find((unit) => unit.sampleOrigin === null && unit.removal === null)
      : undefined;
  const replacementUnitId = next?.inspectionUnitId ?? null;
  const units = run.units.map((unit): InspectionUnitView => {
    if (unit === taken) {
      return { ...unit, sampleOrigin: null, removal };
    }
    return unit === next ? { ...unit, sampleOrigin: 'plan' } : unit;
  });
  return { run: recounted({ ...run, units }), replacementUnitId };
}
