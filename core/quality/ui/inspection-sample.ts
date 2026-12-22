import type { InspectionSetup, InspectionUnitView, Score } from '@loomtiq/contracts';

/** The standards and catalogues behind `MemoryInspectionApi`. Neutral words only: core knows no industry. */
export const inspectionSetupSample: InspectionSetup = {
  standards: [
    {
      code: 'standard_a',
      version: 1,
      packVersion: '1',
      label: 'Standard A',
      isDefault: true,
      unitLabel: 'Unit',
      minimumUnits: 1,
      characteristics: [{ code: 'width', label: 'Width', unit: 'MTR', required: true }],
      measures: [{ code: 'defect_count', label: 'Defects', decimals: 0 }],
      scoringMethodKey: 'count',
    },
    {
      code: 'standard_b',
      version: 1,
      packVersion: '1',
      label: 'Standard B',
      isDefault: false,
      unitLabel: 'Unit',
      minimumUnits: 2,
      characteristics: [{ code: 'width', label: 'Width', unit: 'MTR', required: true }],
      measures: [{ code: 'defect_count', label: 'Defects', decimals: 0 }],
      scoringMethodKey: 'count',
    },
  ],
  severityClasses: [{ code: 'minor', label: 'Minor', hint: null }],
  zones: [{ code: 'zone_a', label: 'Zone A' }],
  defects: [{ code: 'defect_a', label: 'Defect A', severityClasses: ['minor'] }],
};

/** How many sample units a started inspection has. */
export const SAMPLE_UNIT_COUNT = 2;

function sampleVerdict(defectCount: number): Score['verdict'] {
  if (defectCount === 0) {
    return 'pass';
  }
  return defectCount === 1 ? 'within_tolerance' : 'fail';
}

/** A simple deterministic score: no defect passes, one is within tolerance, more fail. */
export function sampleScore(unit: Pick<InspectionUnitView, 'defects'>): Score {
  const defectCount = unit.defects.length;
  return {
    verdict: sampleVerdict(defectCount),
    grade: null,
    measures: [
      { code: 'defect_count', value: String(defectCount), unit: null, decimals: 0, limit: null },
    ],
  };
}
