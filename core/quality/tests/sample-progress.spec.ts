import type { SampleOrigin, SamplingPlan } from '@loomtiq/contracts';
import { missingFromSample } from '../application/sample-progress';

const manualPlan: SamplingPlan = {
  method: 'percentage',
  basis: 'units',
  percentage: '10',
  minimum: 4,
  selection: 'manual',
  onUnitFail: { action: 'none' },
  flaggedUnitsJoin: true,
};

/** A small lot in which most units are flagged leaves fewer units to choose than the plan asks for. */
describe('a sample the inspector picks from a lot with flagged units', () => {
  const lotOfFive = { lotCode: 'LOT-A', lotSize: 5, targetSize: 4 };

  function finishedUnits(origin: SampleOrigin, count: number) {
    return Array.from({ length: count }, (_unit, index) => ({
      id: `${origin}-${index}`,
      label: `${origin}-${index}`,
      state: 'finished',
      piecesChecked: null,
      origin,
      lotCode: 'LOT-A',
    }));
  }

  function missing(plan: SamplingPlan, chosenCount: number, hasFailedUnit = false) {
    const base = { round: 1, furtherUnits: null, skipped: false, tableRow: null };
    const sample = [...finishedUnits('flag', 2), ...finishedUnits('inspector', chosenCount)];
    return missingFromSample({ ...base, plan, lots: [lotOfFive] }, sample, hasFailedUnit).named;
  }

  it('#2055 TC3 is finished once every unit of the lot is', () => {
    expect(missing(manualPlan, 3)).toEqual([]);
  });

  it('#2055 TC3 still needs every unit that is not flagged', () => {
    expect(missing(manualPlan, 2)).toEqual(['LOT-A: 2 of 3']);
  });

  it('#2055 TC4 is finished once every unit of the lot is, after a failed one too', () => {
    const plan: SamplingPlan = { ...manualPlan, onUnitFail: { action: 'all' } };
    expect(missing(plan, 3, true)).toEqual([]);
  });
});
