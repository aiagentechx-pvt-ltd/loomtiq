import { moduleName, postgresSchema } from '../domain/name';

describe('support', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('support');
    expect(postgresSchema).toBe('support');
  });
});
