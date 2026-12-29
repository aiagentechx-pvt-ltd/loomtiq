import type { InspectionSetup, StandardLimits } from '@loomtiq/contracts';
import { characteristicLimitsSample, inspectionSetupSample } from './inspection-sample';

const [countedStandard] = inspectionSetupSample.standards;
const [measuredStandard] = characteristicLimitsSample.setup.standards;
if (!countedStandard || !measuredStandard) {
  throw new Error('The inspection samples need a standard each.');
}

/** Two standards of different scoring methods. The tenant may set the limits of the first. */
export const standardsSample: InspectionSetup = {
  ...inspectionSetupSample,
  standards: [
    { ...countedStandard, version: 2, scoringMethodKey: 'acceptance_count' },
    {
      ...measuredStandard,
      code: 'standard_b',
      label: 'Standard B',
      isDefault: false,
    },
  ],
};

/** The tenant set one limit of Standard A and left the other to the pack. */
export const standardLimitsSample: StandardLimits = {
  standardCode: 'standard_a',
  label: 'Standard A',
  packLimits: { unit_pass: '20', lot_average: '16' },
  asOf: '2026-12-01',
  current: {
    limits: { unit_pass: '18.5' },
    validFrom: '2026-11-01',
    validTo: null,
    version: 2,
  },
  planned: null,
};
