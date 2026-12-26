import {
  checkQualityPack,
  defectsPackSchema,
  samplingTablesPackSchema,
  standardsPackSchema,
} from '../domain';

const percentagePlan = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  percentage: '10',
  minimum: 4,
  flaggedUnitsJoin: true,
  onUnitFail: { action: 'raise', raisedPercentage: '30' },
};

const tablePlan = {
  method: 'acceptance_table',
  basis: 'pieces',
  selection: 'manual',
  tableCode: 'table_a',
  flaggedUnitsJoin: false,
  onUnitFail: { action: 'none' },
};

const standard = {
  code: 'standard_a',
  version: 1,
  labelKey: 'pack.quality.standard_a',
  unitLabelKey: 'pack.quality.unit_a',
  isDefault: true,
  minimumUnits: 1,
  characteristics: [
    { code: 'length', labelKey: 'pack.quality.length', unit: 'MTR', required: true },
  ],
  measures: [],
  scoringMethodKey: 'acceptance_count',
  parameters: {},
};

const defects = {
  severityClasses: [
    { code: 'major', labelKey: 'pack.quality.major' },
    { code: 'minor', labelKey: 'pack.quality.minor' },
  ],
  zones: [],
  defects: [],
};

const firstBand = {
  lotSizeFrom: 1,
  lotSizeTo: 50,
  sampleSize: 8,
  classes: { major: { accept: 0, reject: 1 }, minor: { accept: 1, reject: 2 } },
};
const lastBand = { ...firstBand, lotSizeFrom: 51, lotSizeTo: null, sampleSize: 13 };

function standardsWith(changes: object) {
  return { standards: [{ ...standard, ...changes }] };
}

function tableOf(...bands: object[]) {
  return { code: 'table_a', labelKey: 'pack.quality.table_a', bands };
}

function tableIssues(...bands: object[]) {
  const { error } = samplingTablesPackSchema.safeParse({ tables: [tableOf(...bands)] });
  return error?.issues.map(({ path, message }) => ({ path: path.join('.'), message }));
}

describe('the sampling plan of a standard', () => {
  it('#2044 TC1 is left out by a standard that has none', () => {
    expect(standardsPackSchema.parse({ standards: [standard] }).standards).toEqual([standard]);
  });

  it('#2044 TC1 is read with its standard', () => {
    const [read] = standardsPackSchema.parse(standardsWith({ sampling: percentagePlan })).standards;
    expect(read?.sampling).toEqual(percentagePlan);
  });

  it.each([
    { name: 'no minimum', change: { minimum: undefined }, field: 'minimum' },
    { name: 'no percentage', change: { percentage: undefined }, field: 'percentage' },
    { name: 'pieces it would pick itself', change: { basis: 'pieces' }, field: 'selection' },
    {
      name: 'a raise without its percentage',
      change: { onUnitFail: { action: 'raise' } },
      field: 'onUnitFail.raisedPercentage',
    },
  ])('#2044 TC2 is refused with $name', ({ change, field }) => {
    const standards = standardsWith({ sampling: { ...percentagePlan, ...change } });
    expect(checkQualityPack(standards, defects)).toEqual([
      expect.objectContaining({ file: 'standards.json', path: `standards.0.sampling.${field}` }),
    ]);
  });
});

describe('the sampling tables of a pack', () => {
  it('#2044 TC3 are read with their bands', () => {
    const tables = [
      tableOf(firstBand, lastBand),
      { ...tableOf({ ...firstBand, lotSizeTo: null }), code: 'table_b' },
    ];
    expect(samplingTablesPackSchema.parse({ tables })).toEqual({ tables });
  });

  it('#2044 TC3 refuse a table with no band', () => {
    expect(tableIssues()).toEqual([
      { path: 'tables.0.bands', message: 'A sampling table must have at least one band.' },
    ]);
  });

  it('#2044 TC3 refuse two tables with one code', () => {
    const tables = [tableOf(firstBand), tableOf(firstBand)];
    expect(samplingTablesPackSchema.safeParse({ tables }).error?.issues).toEqual([
      expect.objectContaining({ message: 'Code "table_a" is listed more than once.' }),
    ]);
  });

  it.each([
    {
      name: 'ends before it starts',
      bands: [firstBand, { ...lastBand, lotSizeTo: 40 }],
      issue: {
        path: 'tables.0.bands.1',
        message: 'Band 51 to 40 of table "table_a" ends before it starts.',
      },
    },
    {
      name: 'overlaps the band before it',
      bands: [firstBand, { ...lastBand, lotSizeFrom: 50 }],
      issue: {
        path: 'tables.0.bands.1',
        message:
          'Band from 50 of table "table_a" does not start at 51, right after the band before it.',
      },
    },
    {
      name: 'leaves a gap',
      bands: [firstBand, { ...lastBand, lotSizeFrom: 60 }],
      issue: {
        path: 'tables.0.bands.1',
        message:
          'Band from 60 of table "table_a" does not start at 51, right after the band before it.',
      },
    },
    {
      name: 'follows an open band',
      bands: [{ ...firstBand, lotSizeTo: null }, lastBand],
      issue: {
        path: 'tables.0.bands.1',
        message: 'Band from 51 of table "table_a" follows a band with no upper end.',
      },
    },
    {
      name: 'is the first and does not start at 1',
      bands: [lastBand],
      issue: {
        path: 'tables.0.bands.0',
        message: 'Band from 51 of table "table_a" does not start at 1, though it is the first.',
      },
    },
  ])('#2044 TC3 refuse a band that $name', ({ bands, issue }) => {
    expect(tableIssues(...bands)).toEqual([issue]);
  });

  it('#2044 TC4 refuse an accept number that is not below its reject number', () => {
    const classes = { ...firstBand.classes, major: { accept: 2, reject: 2 } };
    expect(tableIssues(firstBand, { ...lastBand, classes })).toEqual([
      {
        path: 'tables.0.bands.1.classes.major.accept',
        message: 'The accept number 2 of class "major" is not below its reject number 2.',
      },
    ]);
  });

  it('#2044 TC4 refuse a band with other severity classes than the first', () => {
    const classes = { major: firstBand.classes.major };
    expect(tableIssues(firstBand, { ...lastBand, classes })).toEqual([
      {
        path: 'tables.0.bands.1.classes',
        message:
          'Band from 51 of table "table_a" and its first band do not both list severity class "minor".',
      },
    ]);
  });
});

describe('the rules across the quality files of a pack', () => {
  const tables = { tables: [tableOf(firstBand, lastBand)] };
  const standards = standardsWith({ sampling: tablePlan });

  it('#2044 TC5 are met by a standard whose table the pack has', () => {
    expect(checkQualityPack(standards, defects, tables)).toEqual([]);
  });

  it('#2044 TC5 refuse a standard whose table the pack does not have', () => {
    expect(checkQualityPack(standards, defects)).toEqual([
      {
        file: 'standards.json',
        path: 'standards.0.sampling.tableCode',
        message:
          'Standard "standard_a" names sampling table "table_a", which the pack does not have.',
      },
    ]);
  });

  it('#2044 TC5 refuse a table for a standard that does not count defects', () => {
    const measured = standardsWith({ sampling: tablePlan, scoringMethodKey: 'method_a' });
    expect(checkQualityPack(measured, defects, tables)).toEqual([
      {
        file: 'standards.json',
        path: 'standards.0.scoringMethodKey',
        message:
          'Standard "standard_a" samples by an acceptance table, so its scoring method is acceptance_count, not method_a.',
      },
    ]);
  });

  it('#2044 TC5 refuse a table that counts a severity class the pack does not have', () => {
    const majorOnly = { ...defects, severityClasses: [defects.severityClasses[0]] };
    expect(checkQualityPack(standards, majorOnly, tables)).toEqual([
      {
        file: 'sampling-tables.json',
        path: 'tables.0',
        message: 'Table "table_a" counts severity class "minor", which defects.json does not list.',
      },
    ]);
  });

  it('#2044 TC6 are met by a pack without tables that needs none', () => {
    expect(checkQualityPack(standardsWith({}), defects)).toEqual([]);
  });
});

describe('the reasons for taking a unit out', () => {
  it('#2044 TC7 are none for a pack that lists none', () => {
    expect(defectsPackSchema.parse(defects).unitRemovalReasons).toEqual([]);
  });

  it('#2044 TC7 refuse a repeated code', () => {
    const reason = { code: 'damaged', labelKey: 'pack.quality.damaged' };
    const repeated = { ...defects, unitRemovalReasons: [reason, reason] };
    expect(checkQualityPack(standardsWith({}), repeated)).toEqual([
      {
        file: 'defects.json',
        path: 'unitRemovalReasons.1.code',
        message: 'Code "damaged" is listed more than once.',
      },
    ]);
  });
});
