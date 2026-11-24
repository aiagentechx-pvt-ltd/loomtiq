import { describeTarget, parseBackfillArgs } from './backfill-plan-allocations';

const tenant = '019e0000-0000-7000-8000-000000000001';

describe('backfill-plan-allocations arguments', () => {
  it('takes one tenant or all of them, and --yes', () => {
    expect(parseBackfillArgs(['--tenant', tenant, '--yes'])).toEqual({
      tenantId: tenant,
      all: false,
      yes: true,
    });
    expect(parseBackfillArgs(['--all'])).toEqual({ tenantId: null, all: true, yes: false });
  });

  it('refuses neither, both, a bad tenant id, and anything else', () => {
    expect(() => parseBackfillArgs([])).toThrow(/exactly one/);
    expect(() => parseBackfillArgs(['--all', '--tenant', tenant])).toThrow(/exactly one/);
    expect(() => parseBackfillArgs(['--tenant', 'nope'])).toThrow(/tenant uuid/);
    expect(() => parseBackfillArgs(['--tenant'])).toThrow(/tenant uuid/);
    expect(() => parseBackfillArgs(['--all', '--force'])).toThrow(/Unknown argument/);
  });

  it('names the target with the password masked', () => {
    expect(describeTarget('postgresql://loomtiq_app:secret@db.example:5432/loomtiq')).toBe(
      'host db.example:5432, database loomtiq, user loomtiq_app:****',
    );
    expect(() => describeTarget('not a url')).toThrow(/not a valid connection URL/);
  });
});
