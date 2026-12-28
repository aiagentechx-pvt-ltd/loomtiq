import {
  inspectionPaths,
  inspectionSetupSchema,
  inspectionStandardSchema,
  startInspectionSchema,
} from '../src/quality-inspection';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

const standard = {
  code: 'std_a',
  version: 1,
  packVersion: '1.0.0',
  label: 'Standard A',
  isDefault: true,
  unitLabel: 'Unit',
  minimumUnits: 1,
  characteristics: [{ code: 'length', label: 'Length', unit: 'MTR', required: true }],
  measures: [{ code: 'score', label: 'Score', decimals: 2 }],
  scoringMethodKey: 'method_a',
};

const startBody = {
  commandId: id,
  businessDate: '2026-12-22',
  requestId: id,
  expectedRequestVersion: 3,
  standardCode: 'std_a',
};

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('inspection standard', () => {
  it('FPI-03 TC1 accepts a standard with one characteristic', () => {
    expect(inspectionStandardSchema.safeParse(standard).success).toBe(true);
  });

  it.each([
    ['no characteristic', { characteristics: [] }, 'characteristics'],
    ['minimum units 0', { minimumUnits: 0 }, 'minimumUnits'],
    [
      'a measure with 7 decimals',
      { measures: [{ code: 'score', label: 'Score', decimals: 7 }] },
      'measures.0.decimals',
    ],
  ])('FPI-03 TC1 refuses a standard with %s at its field', (_name, change, path) => {
    const result = inspectionStandardSchema.safeParse({ ...standard, ...change });
    expect(issuePaths(result)).toContain(path);
  });
});

describe('a read from an older server', () => {
  it('#2040 TC4 has no sampling plan and no removal reasons', () => {
    const setup = { standards: [standard], severityClasses: [], zones: [], defects: [] };
    expect(inspectionSetupSchema.parse(setup)).toEqual({
      ...setup,
      standards: [{ ...standard, sampling: null, samplingTable: null }],
      unitRemovalReasons: [],
    });
  });
});

describe('start inspection', () => {
  it('FPI-03 TC2 accepts a start body and names the endpoints', () => {
    expect(startInspectionSchema.safeParse(startBody).success).toBe(true);
    expect(inspectionPaths.start).toBe('/v1/quality/requests/{requestId}/inspection/start');
  });

  it.each([
    ['no standard code', { standardCode: undefined }, 'standardCode'],
    ['a command id that is not version 7', { commandId: versionFourId }, 'commandId'],
    ['version 0', { expectedRequestVersion: 0 }, 'expectedRequestVersion'],
  ])('FPI-03 TC2 refuses %s at the field', (_name, change, path) => {
    const result = startInspectionSchema.safeParse({ ...startBody, ...change });
    expect(issuePaths(result)).toContain(path);
  });
});
