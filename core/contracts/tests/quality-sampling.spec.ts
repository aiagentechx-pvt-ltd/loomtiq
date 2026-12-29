import {
  inspectionSampleSchema,
  removeSampleUnitResultSchema,
  removeSampleUnitSchema,
  samplingPaths,
  samplingPlanSchema,
} from '../src/quality-sampling';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

const percentagePlan = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  percentage: '10',
  minimum: 4,
  flaggedUnitsJoin: false,
  onUnitFail: { action: 'none' },
};

/** A plan whose method takes no numbers. */
const wholeLotPlan = {
  method: 'all',
  basis: 'units',
  selection: 'systematic',
  flaggedUnitsJoin: false,
  onUnitFail: { action: 'none' },
};

const sample = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  plan: percentagePlan,
  targetSize: 4,
  lotSize: 40,
  unitsInSample: 4,
  unitsFinished: 1,
  piecesChecked: 0,
  raised: false,
  skipped: false,
  lots: [{ lotCode: null, lotSize: 40, targetSize: 4 }],
};

const removal = { commandId: id, inspectionUnitId: id, reasonCode: 'not_found' };

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

const planIssues = (plan: unknown) => issuePaths(samplingPlanSchema.safeParse(plan));

describe('sampling plan', () => {
  it.each([
    ['percentage', { ...percentagePlan, maximum: 8 }],
    ['fixed', { ...wholeLotPlan, method: 'fixed', fixedCount: 3 }],
    ['acceptance_table', { ...wholeLotPlan, method: 'acceptance_table', tableCode: 'table_a' }],
    ['all', wholeLotPlan],
  ])('#2040 TC1 accepts the numbers of the method %s', (_method, plan) => {
    expect(samplingPlanSchema.parse(plan)).toEqual(plan);
  });

  it.each([
    [
      'a percentage without its percentage',
      { ...percentagePlan, percentage: undefined },
      'percentage',
    ],
    ['a percentage without its minimum', { ...percentagePlan, minimum: undefined }, 'minimum'],
    ['a percentage with a fixed count', { ...percentagePlan, fixedCount: 3 }, 'fixedCount'],
    ['a percentage with a table', { ...percentagePlan, tableCode: 'table_a' }, 'tableCode'],
    ['a fixed plan without its count', { ...wholeLotPlan, method: 'fixed' }, 'fixedCount'],
    [
      'a table plan without its table',
      { ...wholeLotPlan, method: 'acceptance_table' },
      'tableCode',
    ],
    ['a whole-lot plan with a minimum', { ...wholeLotPlan, minimum: 1 }, 'minimum'],
    ['a maximum below the minimum', { ...percentagePlan, maximum: 3 }, 'maximum'],
  ])('#2040 TC1 refuses %s at the field', (_name, plan, field) => {
    expect(planIssues(plan)).toEqual([field]);
  });

  it('#2040 TC2 takes pieces only when the inspector picks the units', () => {
    const piecesPlan = { ...wholeLotPlan, method: 'fixed', fixedCount: 50, basis: 'pieces' };
    expect(planIssues(piecesPlan)).toEqual(['selection']);
    expect(planIssues({ ...piecesPlan, selection: 'manual' })).toEqual([]);
  });

  it.each(['10', '0.5', '12.5', '99.999999', '100', '100.0'])(
    '#2040 TC3 accepts %s percent',
    (percentage) => {
      expect(planIssues({ ...percentagePlan, percentage })).toEqual([]);
    },
  );

  it.each([10, '0', '0.00', '100.5', '101', '-1'])(
    '#2040 TC3 refuses %j as a percentage',
    (percentage) => {
      expect(planIssues({ ...percentagePlan, percentage })).toContain('percentage');
    },
  );

  it.each([
    ['raise without its percentage', { action: 'raise' }],
    ['none with a percentage', { action: 'none', raisedPercentage: '30' }],
    ['all with a percentage', { action: 'all', raisedPercentage: '30' }],
  ])('#2040 TC3 refuses a failed unit answered by %s', (_name, onUnitFail) => {
    expect(planIssues({ ...percentagePlan, onUnitFail })).toEqual(['onUnitFail.raisedPercentage']);
  });

  it('#2040 TC3 accepts a failed unit that raises the sample to a percentage', () => {
    const onUnitFail = { action: 'raise', raisedPercentage: '30' };
    expect(planIssues({ ...percentagePlan, onUnitFail })).toEqual([]);
  });
});

describe('sample of a run', () => {
  it('#2040 TC6 may be empty when the plan was skipped', () => {
    const skipped = { ...sample, skipped: true, targetSize: 0, lots: [] };
    expect(inspectionSampleSchema.safeParse(skipped).success).toBe(true);
  });

  it('#2071 TC6 carries the plan it was picked by', () => {
    expect(inspectionSampleSchema.parse(sample).plan).toEqual(percentagePlan);
    expect(issuePaths(inspectionSampleSchema.safeParse({ ...sample, plan: undefined }))).toEqual([
      'plan',
    ]);
  });

  it('#2040 TC6 has a target of at least 1 when the plan was used', () => {
    expect(inspectionSampleSchema.safeParse(sample).success).toBe(true);
    expect(issuePaths(inspectionSampleSchema.safeParse({ ...sample, targetSize: 0 }))).toEqual([
      'targetSize',
    ]);
  });
});

describe('take a unit out of the sample', () => {
  it('#2040 TC7 accepts a unit and a reason code, and names the endpoint', () => {
    expect(removeSampleUnitSchema.parse(removal)).toEqual(removal);
    expect(samplingPaths.removeUnit).toBe(
      '/v1/quality/inspection-units/{inspectionUnitId}/sample-removal',
    );
  });

  it.each(['commandId', 'inspectionUnitId', 'reasonCode'])('#2040 TC7 requires %s', (field) => {
    const result = removeSampleUnitSchema.safeParse({ ...removal, [field]: undefined });
    expect(issuePaths(result)).toEqual([field]);
  });

  it('#2040 TC7 refuses a command id that is not version 7', () => {
    const result = removeSampleUnitSchema.safeParse({ ...removal, commandId: versionFourId });
    expect(issuePaths(result)).toEqual(['commandId']);
  });

  it.each([id, null])('#2040 TC7 answers the replacement %s', (replacementUnitId) => {
    const answer = { commandId: id, inspectionUnitId: id, replacementUnitId };
    expect(removeSampleUnitResultSchema.parse(answer)).toEqual(answer);
  });
});
