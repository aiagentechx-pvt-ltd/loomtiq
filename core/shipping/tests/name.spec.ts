import { moduleName, postgresSchema } from '../domain/name';

describe('shipping', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('shipping');
    expect(postgresSchema).toBe('shipping');
  });
});
