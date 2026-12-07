import { moduleName, postgresSchema } from '../domain/name';

describe('gate', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('gate');
    expect(postgresSchema).toBe('gate');
  });
});
