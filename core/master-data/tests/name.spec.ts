import { moduleName, postgresSchema } from '../domain/name';

describe('master-data', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('master-data');
    expect(postgresSchema).toBe('master_data');
  });
});
