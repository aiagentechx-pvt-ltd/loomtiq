import { moduleName, postgresSchema } from '../domain/name';

describe('labelling', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('labelling');
    expect(postgresSchema).toBe('labelling');
  });
});
