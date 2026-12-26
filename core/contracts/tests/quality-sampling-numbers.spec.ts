import {
  clearSamplingNumbersSchema,
  samplingNumbersMessages,
  setSamplingNumbersSchema,
  standardSamplingNumbersSchema,
} from '../src/quality-sampling-numbers';

const body = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000010',
  numbers: { percentage: '15', minimum: 5 },
  version: null,
};

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

const setIssues = (change: Record<string, unknown>) =>
  issuePaths(setSamplingNumbersSchema.safeParse({ ...body, ...change }));

describe('the sampling numbers a tenant sets for a standard', () => {
  it('#2041 TC1 may leave numbers out', () => {
    expect(setSamplingNumbersSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['no command id', { commandId: undefined }, 'commandId'],
    ['a date that does not exist', { validFrom: '2027-02-30' }, 'validFrom'],
    ['no version', { version: undefined }, 'version'],
  ])('#2041 TC1 refuses %s at its field', (_name, change, path) => {
    expect(setIssues(change)).toEqual([path]);
  });

  it('#2041 TC2 names at least one number', () => {
    const result = setSamplingNumbersSchema.safeParse({ ...body, numbers: {} });
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([
      samplingNumbersMessages.oneNeeded,
    ]);
    expect(issuePaths(result)).toEqual(['numbers']);
  });

  it.each([
    [{ percentage: 15 }, 'numbers.percentage'],
    [{ percentage: '0' }, 'numbers.percentage'],
    [{ percentage: '101' }, 'numbers.percentage'],
    [{ raisedPercentage: '0' }, 'numbers.raisedPercentage'],
    [{ minimum: 0 }, 'numbers.minimum'],
    [{ maximum: 1.5 }, 'numbers.maximum'],
    [{ flaggedUnitsJoin: 'true' }, 'numbers.flaggedUnitsJoin'],
  ])('#2041 TC3 TC4 refuses %j at its field', (numbers, path) => {
    expect(setIssues({ numbers })).toEqual([path]);
  });

  it('#2041 TC4 takes the switch for flagged units and a fixed count', () => {
    const numbers = { flaggedUnitsJoin: false, fixedCount: 3 };
    expect(setSamplingNumbersSchema.parse({ ...body, numbers }).numbers).toEqual(numbers);
  });

  it("#2041 TC5 are read beside the pack's numbers, with the current and the planned change", () => {
    const read = {
      standardCode: 'standard_a',
      label: 'Standard A',
      method: 'percentage',
      packNumbers: { percentage: '10', minimum: 4, flaggedUnitsJoin: false },
      asOf: '2026-12-26',
      current: { numbers: { minimum: 5 }, validFrom: '2026-12-01', validTo: null, version: 1 },
      planned: null,
    };
    expect(standardSamplingNumbersSchema.parse(read)).toEqual(read);
    const packOnly = { ...read, current: null };
    expect(standardSamplingNumbersSchema.parse(packOnly)).toEqual(packOnly);
  });

  it('#2041 TC6 are cleared only with the version that was read', () => {
    const { commandId } = body;
    expect(issuePaths(clearSamplingNumbersSchema.safeParse({ commandId }))).toEqual(['version']);
  });
});
