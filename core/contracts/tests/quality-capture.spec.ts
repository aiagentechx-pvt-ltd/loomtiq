import {
  capturePaths,
  defectLineSchema,
  finishInspectionSchema,
  finishUnitSchema,
  inspectionRunSchema,
  recordCharacteristicResultSchema,
  recordDefectSchema,
  voidResultLineSchema,
} from '../src/quality-capture';
import { inspectionStandardSchema } from '../src/quality-inspection';

const commandId = '0199b2a0-7c31-7abc-8def-000000000010';
const otherId = '0199b2a0-7c31-7abc-8def-000000000011';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const envelope = { commandId, businessDate: '2026-12-22' };

const defectBody = {
  ...envelope,
  inspectionUnitId: otherId,
  defectCode: 'defect_a',
  severityClass: 'class_a',
  along: { value: '2.500000', unit: 'MTR' },
  zone: 'zone_a',
};

const measurementBody = {
  ...envelope,
  inspectionUnitId: otherId,
  characteristicCode: 'length',
  value: { value: '100.000000', unit: 'MTR' },
};

const voidBody = {
  ...envelope,
  inspectionUnitId: otherId,
  lineKind: 'defect',
  lineId: otherId,
  reason: 'Entered on the wrong unit',
};

const score = {
  verdict: 'pass',
  grade: null,
  measures: [{ code: 'score', value: '12.5', unit: null, decimals: 1, limit: '20' }],
};

const finishedUnit = {
  inspectionUnitId: otherId,
  stockKeyId: 'key-unit-1',
  label: 'Unit 1',
  quantity: { value: '100.000000', unit: 'MTR' },
  state: 'finished',
  measurements: [],
  defects: [],
  score,
  scoreIsLive: false,
  missingCharacteristics: [],
};

const run = {
  inspectionId: otherId,
  requestId: otherId,
  requestVersion: 3,
  requestState: 'ready',
  state: 'open',
  standard: { code: 'std_a', version: 1, label: 'Standard A', unitLabel: 'Unit', minimumUnits: 1 },
  units: [finishedUnit],
  lotResult: null,
};

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('record a defect', () => {
  it('#941 TC1 accepts a defect with a zone and a position along the unit', () => {
    expect(recordDefectSchema.safeParse(defectBody).success).toBe(true);
  });

  it('#941 TC1 accepts a defect with no zone and no position', () => {
    const result = recordDefectSchema.safeParse({ ...defectBody, along: null, zone: null });
    expect(result.success).toBe(true);
  });

  it.each(['defectCode', 'severityClass'])('#941 TC1 requires %s', (field) => {
    const { [field]: _removed, ...rest } = defectBody as Record<string, unknown>;
    expect(issuePaths(recordDefectSchema.safeParse(rest))).toContain(field);
  });

  it('#941 TC1 refuses a position given as a JavaScript number', () => {
    const result = recordDefectSchema.safeParse({ ...defectBody, along: 2.5 });
    expect(issuePaths(result)).toContain('along');
  });

  it('#941 TC1 refuses a position whose value is a JavaScript number', () => {
    const result = recordDefectSchema.safeParse({
      ...defectBody,
      along: { value: 2.5, unit: 'MTR' },
    });
    expect(issuePaths(result)).toContain('along.value');
  });
});

describe('photos of a defect', () => {
  const photoIds = (count: number) =>
    Array.from({ length: count }, (_, index) => `0199b2a0-7c31-7abc-8def-0d000000000${index}`);

  it('#2042 TC8 accepts five photos', () => {
    const body = { ...defectBody, photoFileIds: photoIds(5) };
    expect(recordDefectSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['six photos', photoIds(6), 'photoFileIds'],
    ['one photo twice', [otherId, otherId], 'photoFileIds'],
    ['one photo twice in other letters', [otherId, otherId.toUpperCase()], 'photoFileIds'],
    ['an id that is not a uuid', ['photo-1'], 'photoFileIds.0'],
  ])('#2042 TC8 refuses %s', (_name, photoFileIds, path) => {
    const result = recordDefectSchema.safeParse({ ...defectBody, photoFileIds });
    expect(issuePaths(result)).toEqual([path]);
  });

  it('#2042 TC9 leaves the photos out when none are given, so an old retry keeps its hash', () => {
    expect(recordDefectSchema.parse(defectBody)).toEqual(defectBody);
  });

  it('#2042 TC10 reads a defect line from an older server as one without photos', () => {
    const { inspectionUnitId: _unit, commandId: _id, businessDate: _date, ...line } = defectBody;
    const recorded = { recordedBy: 'Inspector A', recordedAt: '2026-12-22T08:00:00.000Z' };
    const parsed = defectLineSchema.parse({ lineId: otherId, ...line, ...recorded });
    expect(parsed.photoFileIds).toEqual([]);
  });

  it('#2042 TC10 names the address a photo is read from', () => {
    expect(capturePaths.defectPhoto).toBe(
      '/v1/quality/inspection-units/{inspectionUnitId}/defects/{lineId}/photos/{fileId}',
    );
  });
});

describe('record a measurement', () => {
  it('#941 TC2 accepts a decimal string with a unit', () => {
    expect(recordCharacteristicResultSchema.safeParse(measurementBody).success).toBe(true);
  });

  it('#941 TC2 accepts a negative value, which the method refuses', () => {
    const result = recordCharacteristicResultSchema.safeParse({
      ...measurementBody,
      value: { value: '-1.000000', unit: 'MTR' },
    });
    expect(result.success).toBe(true);
  });

  it('#941 TC2 refuses a value given as a JavaScript number', () => {
    const result = recordCharacteristicResultSchema.safeParse({
      ...measurementBody,
      value: { value: 100, unit: 'MTR' },
    });
    expect(issuePaths(result)).toContain('value.value');
  });

  it('#941 TC2 refuses a value with no unit', () => {
    const result = recordCharacteristicResultSchema.safeParse({
      ...measurementBody,
      value: { value: '100.000000' },
    });
    expect(issuePaths(result)).toContain('value.unit');
  });
});

describe('void a result line', () => {
  it('#941 TC3 trims the reason', () => {
    const result = voidResultLineSchema.parse({ ...voidBody, reason: '  Wrong unit  ' });
    expect(result.reason).toBe('Wrong unit');
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['only spaces', '   '],
    ['over 200 characters', 'x'.repeat(201)],
  ])('#941 TC3 refuses a reason that is %s', (_name, reason) => {
    const result = voidResultLineSchema.safeParse({ ...voidBody, reason });
    expect(issuePaths(result)).toContain('reason');
  });

  it('#941 TC3 accepts a reason of exactly 200 characters', () => {
    const result = voidResultLineSchema.safeParse({ ...voidBody, reason: 'x'.repeat(200) });
    expect(result.success).toBe(true);
  });
});

describe('command ids', () => {
  it.each([
    ['record a measurement', recordCharacteristicResultSchema, measurementBody],
    ['record a defect', recordDefectSchema, defectBody],
    ['void a line', voidResultLineSchema, voidBody],
    ['finish a unit', finishUnitSchema, { ...envelope, inspectionUnitId: otherId }],
    [
      'finish the lot',
      finishInspectionSchema,
      { ...envelope, requestId: otherId, expectedRequestVersion: 3 },
    ],
  ])('#941 TC4 %s accepts a UUIDv7 command id', (_name, schema, body) => {
    expect(schema.safeParse(body).success).toBe(true);
  });

  it.each([
    ['record a measurement', recordCharacteristicResultSchema, measurementBody],
    ['record a defect', recordDefectSchema, defectBody],
    ['void a line', voidResultLineSchema, voidBody],
    ['finish a unit', finishUnitSchema, { ...envelope, inspectionUnitId: otherId }],
    [
      'finish the lot',
      finishInspectionSchema,
      { ...envelope, requestId: otherId, expectedRequestVersion: 3 },
    ],
  ])('#941 TC4 %s refuses a command id that is not UUIDv7', (_name, schema, body) => {
    const result = schema.safeParse({ ...body, commandId: versionFourId });
    expect(issuePaths(result)).toContain('commandId');
  });
});

describe('finish a unit', () => {
  const body = { ...envelope, inspectionUnitId: otherId };

  it('#2040 TC8 leaves the pieces out when none are given, so an old retry keeps its hash', () => {
    expect(finishUnitSchema.parse(body)).toEqual(body);
  });

  it('#2040 TC8 takes the pieces checked as a whole number from 1', () => {
    expect(finishUnitSchema.parse({ ...body, piecesChecked: 20 }).piecesChecked).toBe(20);
  });

  it.each([0, 1.5, '20'])('#2040 TC8 refuses %j pieces', (piecesChecked) => {
    const result = finishUnitSchema.safeParse({ ...body, piecesChecked });
    expect(issuePaths(result)).toEqual(['piecesChecked']);
  });
});

describe('inspection run read', () => {
  it('#2040 TC5 parses a run from an older server, with no sample', () => {
    const parsed = inspectionRunSchema.parse(run);
    expect(parsed.sample).toBeNull();
    expect(parsed.units[0]).toMatchObject({
      lotCode: null,
      sampleOrigin: null,
      removal: null,
      piecesChecked: null,
    });
  });

  it('#2042 TC6 reads a run from an older server as the first round', () => {
    const lotResult = { ...score, unitsInspected: 1 };
    const parsed = inspectionRunSchema.parse({ ...run, state: 'finished', lotResult });
    expect(parsed).toMatchObject({ round: 1, furtherUnits: null, lotResult: { rounds: 1 } });
    expect(parsed.units[0]?.earlierResult).toBeNull();
  });

  it('#941 TC5 parses a finished unit', () => {
    expect(inspectionRunSchema.safeParse(run).success).toBe(true);
  });

  it('#941 TC5 parses an open unit with no score and a missing characteristic', () => {
    const openUnit = {
      ...finishedUnit,
      state: 'open',
      score: null,
      scoreIsLive: true,
      missingCharacteristics: ['length'],
    };
    const result = inspectionRunSchema.safeParse({ ...run, units: [openUnit] });
    expect(result.success).toBe(true);
  });

  it('#941 TC5 parses a run whose lot is not finished, with no lot result', () => {
    const result = inspectionRunSchema.parse(run);
    expect(result.lotResult).toBeNull();
  });

  it('#941 TC5 parses a finished lot with its result', () => {
    const lotResult = { ...score, unitsInspected: 1 };
    const result = inspectionRunSchema.safeParse({ ...run, state: 'finished', lotResult });
    expect(result.success).toBe(true);
  });

  it('#941 TC5 parses a measure whose limit is null', () => {
    const noLimit = { ...score, measures: [{ ...score.measures[0], limit: null }] };
    const result = inspectionRunSchema.safeParse({
      ...run,
      units: [{ ...finishedUnit, score: noLimit }],
    });
    expect(result.success).toBe(true);
  });

  it('#941 TC5 refuses a measure value given as a JavaScript number', () => {
    const badScore = { ...score, measures: [{ ...score.measures[0], value: 12.5 }] };
    const result = inspectionRunSchema.safeParse({
      ...run,
      units: [{ ...finishedUnit, score: badScore }],
    });
    expect(issuePaths(result)).toContain('units.0.score.measures.0.value');
  });

  it('#1438 TC1 keeps the scoring method key of the standard', () => {
    const standard = { ...run.standard, scoringMethodKey: 'method_a' };
    const result = inspectionRunSchema.parse({ ...run, standard });
    expect(result.standard.scoringMethodKey).toBe('method_a');
  });

  it('#1438 TC2 parses a run from an older server, with no scoring method key', () => {
    const result = inspectionRunSchema.parse(run);
    expect(result.standard).not.toHaveProperty('scoringMethodKey');
  });

  it.each([
    ['empty', ''],
    ['not a code', 'Method A!'],
  ])('#1438 TC3 refuses a scoring method key that is %s, as the standard does', (_name, key) => {
    const inRun = inspectionRunSchema.safeParse({
      ...run,
      standard: { ...run.standard, scoringMethodKey: key },
    });
    const inStandard = inspectionStandardSchema.shape.scoringMethodKey.safeParse(key);
    expect(issuePaths(inRun)).toEqual(['standard.scoringMethodKey']);
    expect(inRun.error?.issues[0]?.message).toBe(inStandard.error?.issues[0]?.message);
  });
});
