import { moduleName, postgresSchema } from '../domain/name';

describe('production', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('production');
    expect(postgresSchema).toBe('production');
  });
});
