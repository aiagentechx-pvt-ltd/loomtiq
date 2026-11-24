import { moduleName, postgresSchema } from '../domain/name';

describe('workforce', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('workforce');
    expect(postgresSchema).toBe('workforce');
  });
});
