import type { InspectionSetup, StandardLimits, StandardSamplingNumbers } from '@loomtiq/contracts';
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

/** Three standards: one samples a percentage, one by a table and one leaves the choice to the inspector. */
export const sampledStandardsSample: InspectionSetup = {
  ...standardsSample,
  severityClasses: [
    { code: 'major', label: 'Major', hint: null },
    { code: 'minor', label: 'Minor', hint: null },
  ],
  standards: [
    {
      ...countedStandard,
      scoringMethodKey: 'acceptance_count',
      sampling: {
        method: 'percentage',
        basis: 'units',
        selection: 'systematic',
        percentage: '10',
        minimum: 4,
        flaggedUnitsJoin: true,
        onUnitFail: { action: 'raise', raisedPercentage: '30' },
      },
    },
    {
      ...measuredStandard,
      code: 'standard_b',
      label: 'Standard B',
      isDefault: false,
      sampling: {
        method: 'acceptance_table',
        basis: 'pieces',
        selection: 'manual',
        tableCode: 'table_a',
        flaggedUnitsJoin: false,
        onUnitFail: { action: 'none' },
      },
      samplingTable: {
        code: 'table_a',
        label: 'Table A',
        classCodes: ['major', 'minor'],
        bands: [
          {
            lotSizeFrom: 2,
            lotSizeTo: 50,
            sampleSize: 8,
            accept: { major: 0, minor: 1 },
            reject: { major: 1, minor: 2 },
          },
          {
            lotSizeFrom: 51,
            lotSizeTo: null,
            sampleSize: 20,
            accept: { major: 1, minor: 2 },
            reject: { major: 2, minor: 3 },
          },
        ],
      },
    },
    {
      ...measuredStandard,
      code: 'standard_c',
      label: 'Standard C',
      isDefault: false,
      minimumUnits: 2,
    },
  ],
};

/** The tenant raised the percentage of Standard A and left the other numbers to the pack. */
export const samplingNumbersSample: StandardSamplingNumbers = {
  standardCode: 'standard_a',
  label: 'Standard A',
  method: 'percentage',
  packNumbers: { percentage: '10', minimum: 4, raisedPercentage: '30', flaggedUnitsJoin: true },
  asOf: '2026-12-01',
  current: {
    numbers: { percentage: '15' },
    validFrom: '2026-11-01',
    validTo: null,
    version: 2,
  },
  planned: null,
};
