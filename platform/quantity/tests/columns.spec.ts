import { getTableConfig, pgTable, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { catchWeightColumns, measuredValueColumn, quantityColumn, quantityColumns } from '../src/columns';

function columnsOf(builders: object) {
  const table = pgTable('sample', { id: uuid('id').primaryKey(), ...builders });
  return getTableConfig(table).columns;
}

describe('quantity column builders', () => {
  it('builds quantity and reading columns in string mode', () => {
    const cols = columnsOf({ qty: quantityColumn('qty'), reading: measuredValueColumn('reading') });
    const types = Object.fromEntries(cols.map((c) => [c.name, c.getSQLType()]));
    expect(types).toMatchObject({ qty: 'numeric(20, 6)', reading: 'numeric(12, 3)' });
  });

  it('builds quantity, unit and base quantity columns', () => {
    const columns = quantityColumns('ordered');
    expect(Object.keys(columns)).toEqual(['orderedQty', 'orderedUomId', 'orderedBaseQty']);
    const cols = columnsOf(columns);
    const types = Object.fromEntries(cols.map((c) => [c.name, c.getSQLType()]));
    expect(types).toMatchObject({
      ordered_qty: 'numeric(20, 6)',
      ordered_uom_id: 'uuid',
      ordered_base_qty: 'numeric(20, 6)',
    });
    expect(cols.slice(1).every((c) => c.notNull)).toBe(true);
  });

  it('builds the catch-weight pair', () => {
    const columns = catchWeightColumns('received');
    expect(Object.keys(columns)).toEqual(['receivedCount', 'receivedWeight']);
    const cols = columnsOf(columns);
    expect(cols.map((c) => c.name)).toEqual(['id', 'received_count', 'received_weight']);
    expect(cols.slice(1).every((c) => c.getSQLType() === 'numeric(20, 6)')).toBe(true);
  });

  it('snake-cases camelCase prefixes and rejects bad ones', () => {
    expect(columnsOf(quantityColumns('lineTotal')).map((c) => c.name)).toContain('line_total_base_qty');
    expect(() => quantityColumns('')).toThrow(/lower camelCase/);
    expect(() => catchWeightColumns('1x')).toThrow(/lower camelCase/);
  });
});
