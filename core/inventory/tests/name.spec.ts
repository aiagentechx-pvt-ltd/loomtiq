import { moduleName, postgresSchema } from '../domain/name';

describe('inventory', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('inventory');
    expect(postgresSchema).toBe('inventory');
  });
});
