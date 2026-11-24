import { postgresSchema } from '../domain/name';

describe('master-data schema', () => {
  it('uses the module Postgres schema', () => {
    expect(masterData.schemaName).toBe(postgresSchema);
    expect(masterData.schemaName).toBe('master_data');
  });
