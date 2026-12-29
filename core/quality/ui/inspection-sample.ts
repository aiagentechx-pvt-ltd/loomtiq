import type {
  InspectionSetup,
  InspectionUnitView,
  Score,
  StandardLimits,
} from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';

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
      sampling: null,
      samplingTable: null,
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
      sampling: null,
      samplingTable: null,
    },
  ],
  severityClasses: [{ code: 'minor', label: 'Minor', hint: null }],
  zones: [{ code: 'zone_a', label: 'Zone A' }],
  defects: [{ code: 'defect_a', label: 'Defect A', severityClasses: ['minor'] }],
  unitRemovalReasons: [],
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
function sampleScore(unit: Pick<InspectionUnitView, 'defects'>): Score {
  const defectCount = unit.defects.length;
  return {
    verdict: sampleVerdict(defectCount),
    grade: null,
    measures: [
      { code: 'defect_count', value: String(defectCount), unit: null, decimals: 0, limit: null },
    ],
  };
}

/** What `MemoryInspectionApi` serves: the setup, and the scores of a unit and of the lot. */
export interface InspectionSample {
  setup: InspectionSetup;
  /** Limits in force, by standard code. A standard with no entry has no limits page. */
  limits?: Readonly<Record<string, StandardLimits>>;
  /** How many units a started inspection has; two when left out. */
  unitCount?: number;
  scoreUnit: (unit: Pick<InspectionUnitView, 'defects' | 'measurements'>) => Score;
  scoreLot: (units: readonly InspectionUnitView[]) => Score;
}

export const defectCountSample: InspectionSample = {
  setup: inspectionSetupSample,
  scoreUnit: sampleScore,
  scoreLot: (units) => sampleScore({ defects: units.flatMap((unit) => unit.defects) }),
};

/** The highest figure of each characteristic, in the characteristic's own unit. */
const sampleMaximums: Readonly<Record<string, string>> = { length: '20', mass: '5' };

/** Judges each reading as typed, without converting its unit. The real scoring method is the server's. */
function limitsScore({ measurements }: Pick<InspectionUnitView, 'measurements'>): Score {
  const measures = measurements.map(({ characteristicCode, value }) => {
    const maximum = sampleMaximums[characteristicCode];
    const isAbove = maximum !== undefined && compareDecimal(value.value, maximum) > 0;
    return {
      code: characteristicCode,
      value: value.value,
      unit: null,
      decimals: 1,
      limit: isAbove ? maximum : null,
    };
  });
  return {
    verdict: measures.some((measure) => measure.limit !== null) ? 'fail' : 'pass',
    grade: null,
    measures,
  };
}

/** The lot fails with its first failed unit, and counts how many failed. */
function limitsLotScore(units: readonly InspectionUnitView[]): Score {
  const failedCount = units.filter((unit) => unit.score?.verdict === 'fail').length;
  return {
    verdict: failedCount > 0 ? 'fail' : 'pass',
    grade: null,
    measures: [
      { code: 'units_failed', value: String(failedCount), unit: null, decimals: 0, limit: null },
    ],
  };
}

/** A standard that judges each characteristic against its limits. */
export const characteristicLimitsSample: InspectionSample = {
  setup: {
    standards: [
      {
        code: 'standard_a',
        version: 1,
        packVersion: '1',
        label: 'Standard A',
        isDefault: true,
        unitLabel: 'Unit',
        minimumUnits: 1,
        characteristics: [
          { code: 'length', label: 'Length', unit: 'MTR', required: true },
          { code: 'mass', label: 'Mass', unit: 'KGM', required: true },
        ],
        measures: [
          { code: 'length', label: 'Length, m', decimals: 1 },
          { code: 'mass', label: 'Mass, kg', decimals: 1 },
          { code: 'units_failed', label: 'Units failed', decimals: 0 },
        ],
        scoringMethodKey: 'characteristic_limits',
        sampling: null,
        samplingTable: null,
      },
    ],
    severityClasses: [],
    zones: [],
    defects: [],
    unitRemovalReasons: [],
  },
  scoreUnit: limitsScore,
  scoreLot: limitsLotScore,
  limits: {
    standard_a: {
      standardCode: 'standard_a',
      label: 'Standard A',
      packLimits: { length: '20', mass: '5' },
      asOf: '2026-12-01',
      current: {
        limits: { length: '18', mass: '4.5' },
        validFrom: '2026-11-01',
        validTo: null,
        version: 2,
      },
      planned: null,
    },
  },
};

/** The same standard with a sampling plan, on a lot of twelve units, and reasons for taking a unit out. */
export const samplingSample: InspectionSample = {
  ...characteristicLimitsSample,
  setup: {
    ...characteristicLimitsSample.setup,
    standards: characteristicLimitsSample.setup.standards.map((standard) => ({
      ...standard,
      sampling: {
        method: 'percentage',
        basis: 'units',
        selection: 'systematic',
        percentage: '10',
        minimum: 4,
        flaggedUnitsJoin: true,
        onUnitFail: { action: 'raise', raisedPercentage: '30' },
      },
    })),
    unitRemovalReasons: [
      { code: 'not_found', label: 'Not found' },
      { code: 'damaged', label: 'Damaged' },
    ],
  },
  unitCount: 12,
};
