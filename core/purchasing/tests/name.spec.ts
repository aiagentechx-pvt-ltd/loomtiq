import { moduleName, postgresSchema } from '../domain/name';

describe('purchasing', () => {
  it('names the module and its Postgres schema', () => {
    expect(moduleName).toBe('purchasing');
    expect(postgresSchema).toBe('purchasing');
  });
});
