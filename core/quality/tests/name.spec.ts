import { moduleName, postgresSchema } from '../domain/name';

describe('quality', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('quality');
    expect(postgresSchema).toBe('quality');
  });
});
