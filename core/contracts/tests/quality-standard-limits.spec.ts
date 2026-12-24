import { clearStandardLimitsSchema, setStandardLimitsSchema } from '../src/quality-standard-limits';

const body = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000010',
  limits: { unit_pass: '25', lot_average: '18.5' },
  version: null,
};

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('#1222 the limits a tenant sets for a standard', () => {
  it('#1222 TC8 may leave a limit out', () => {
    expect(setStandardLimitsSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['a negative limit', { limits: { unit_pass: '-1' } }, 'limits.unit_pass'],
    ['a leading zero', { limits: { unit_pass: '015' } }, 'limits.unit_pass'],
    ['a limit written as a JSON number', { limits: { unit_pass: 25 } }, 'limits.unit_pass'],
    ['a date that does not exist', { validFrom: '2027-02-30' }, 'validFrom'],
    ['no command id', { commandId: undefined }, 'commandId'],
    ['no version', { version: undefined }, 'version'],
  ])('#1222 TC6 refuses %s at its field', (_name, change, path) => {
    expect(issuePaths(setStandardLimitsSchema.safeParse({ ...body, ...change }))).toEqual([path]);
  });

  it('#1222 TC9 are cleared only with the version that was read', () => {
    const { commandId } = body;
    expect(issuePaths(clearStandardLimitsSchema.safeParse({ commandId, version: null }))).toEqual([
      'version',
    ]);
  });
});
