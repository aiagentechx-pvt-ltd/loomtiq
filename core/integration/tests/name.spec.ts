import { moduleName, postgresSchema } from '../domain/name';

describe('integration', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('integration');
    expect(postgresSchema).toBe('integration');
  });
});
