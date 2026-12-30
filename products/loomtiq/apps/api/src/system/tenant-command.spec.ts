import { describeTarget, messageWithCauses, parseTenantCommandArgs } from './tenant-command';

const tenant = '019e0000-0000-7000-8000-000000000001';

describe('the arguments of a command for tenants', () => {
  it('takes one tenant or all of them, and --yes', () => {
    expect(parseTenantCommandArgs('rebuild', ['--tenant', tenant, '--yes'])).toEqual({
      tenantId: tenant,
      all: false,
      yes: true,
    });
    expect(parseTenantCommandArgs('rebuild', ['--all'])).toEqual({
      tenantId: null,
      all: true,
      yes: false,
    });
  });

  it('refuses neither, both, a bad tenant id, and anything else', () => {
    expect(() => parseTenantCommandArgs('rebuild', [])).toThrow(/exactly one/);
    expect(() => parseTenantCommandArgs('rebuild', ['--all', '--tenant', tenant])).toThrow(
      /exactly one/,
    );
    expect(() => parseTenantCommandArgs('rebuild', ['--tenant', 'nope'])).toThrow(/tenant uuid/);
    expect(() => parseTenantCommandArgs('rebuild', ['--tenant'])).toThrow(/tenant uuid/);
    expect(() => parseTenantCommandArgs('rebuild', ['--all', '--force'])).toThrow(
      /Unknown argument/,
    );
  });

  it('names the target with the password masked', () => {
    expect(describeTarget('postgresql://loomtiq_app:secret@db.example:5432/loomtiq')).toBe(
      'host db.example:5432, database loomtiq, user loomtiq_app:****',
    );
    expect(() => describeTarget('not a url')).toThrow(/not a valid connection URL/);
  });
});

describe('the message of a command that failed', () => {
  it('names every cause, so a failed query says why', () => {
    const query = new Error('Failed query: select 1', { cause: new Error('connection refused') });

    expect(messageWithCauses(new Error('The figures are partly filled.', { cause: query }))).toBe(
      'The figures are partly filled.\nCause: Failed query: select 1\nCause: connection refused',
    );
    expect(messageWithCauses(new Error('Not run.'))).toBe('Not run.');
  });
});
