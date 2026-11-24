import { getTableConfig } from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '../src';

describe('column helpers', () => {
  it('builds a module table with a UUIDv7 key and the standard columns', () => {
    const probe = moduleSchema('probe');
    const widget = probe.table('widget', {
      id: uuidV7PrimaryKey(),
      ...standardColumns(),
    });
    const config = getTableConfig(widget);
    expect(config.schema).toBe('probe');
    expect(config.name).toBe('widget');
    expect(config.columns.map((column) => column.name).sort()).toEqual([
      'created_at',
      'created_by',
      'id',
      'tenant_id',
      'updated_at',
      'updated_by',
      'version',
    ]);
    const version = config.columns.find((column) => column.name === 'version');
    expect(version?.notNull).toBe(true);
    expect(version?.hasDefault).toBe(true);
  });

  it('rejects a schema name Postgres would not accept', () => {
    expect(() => moduleSchema('Master-Data')).toThrow(/Postgres schema/);
  });
});
