import { describe, expect, it } from 'vitest';
import { stockQuerySchema } from '../src/inventory-read';
import {
  stockGroupPageSchema,
  stockGroupQuerySchema,
  stockGroupSchema,
} from '../src/inventory-stock-groups';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const lotId = '0199b2a0-7c31-7abc-8def-000000000011';

const itemLotGroup = {
  groupBy: 'item_lot' as const,
  item: { id, code: 'FAB-001', name: 'Cotton poplin' },
  lot: { id: lotId, code: 'L-2291' },
  quantities: [
    { value: '12.5', unit: 'MTR' },
    { value: '4', unit: 'NAR' },
  ],
  stockLineCount: 3,
};

describe('stock groups and the lot filter', () => {
  it('#1831 TC1 keeps units of measure apart', () => {
    expect(stockGroupSchema.parse(itemLotGroup).quantities).toEqual([
      { value: '12.5', unit: 'MTR' },
      { value: '4', unit: 'NAR' },
    ]);
    expect(
      stockGroupPageSchema.parse({ rows: [itemLotGroup], nextPageToken: null }).rows,
    ).toHaveLength(1);
    expect(
      stockGroupSchema.safeParse({
        ...itemLotGroup,
        quantities: [
          { value: '12.5', unit: 'MTR' },
          { value: '1', unit: 'MTR' },
        ],
      }).success,
    ).toBe(false);
  });

  it('#1831 TC2 filters by lot', () => {
    expect(stockQuerySchema.parse({ lotId }).lotId).toBe(lotId);
    expect(stockGroupQuerySchema.parse({ groupBy: 'item_lot', lotId }).lotId).toBe(lotId);
  });

  it('#1831 TC3 refuses an unknown grouping', () => {
    expect(stockGroupQuerySchema.safeParse({ groupBy: 'customer_order' }).success).toBe(false);
    expect(stockGroupQuerySchema.parse({ groupBy: 'place' }).groupBy).toBe('place');
  });
});
