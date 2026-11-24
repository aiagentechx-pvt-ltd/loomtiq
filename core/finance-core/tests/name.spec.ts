import { moduleName, postgresSchema } from '../domain/name';

describe('finance-core', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('finance-core');
    expect(postgresSchema).toBe('finance_core');
  });
});
