import { inventoryCommandPaths } from '../src/inventory-commands';
import {
  inventoryReadPaths,
  ledgerQuerySchema,
  ledgerRowSchema,
  locationListSchema,
  quantitySchema,
  signedQuantitySchema,
  stockAttributeSchema,
  stockLineSchema,
  stockQuerySchema,
} from '../src/inventory-read';

const id = '0199b2a0-7c31-7abc-8def-000000000010';

const ledgerPlace = { locationId: id, code: 'BIN-1', status: 'available' as const };

const ledgerRowBase = {
  movementId: id,
  lineId: id,
  movementType: 'production_report',
  postedAt: '2026-12-03T10:00:00.000Z',
  businessDate: '2026-12-03',
  from: ledgerPlace,
  to: ledgerPlace,
  quantity: { value: '1', unit: 'NAR' },
  baseQuantity: { value: '1', unit: 'NAR' },
  reasonCode: null,
  postedBy: { id, name: 'clerk@example.com' },
  reversalOf: null,
};

const stockLineWithMissingData = {
  stockKeyId: id,
  item: { id, code: 'FAB-001', name: 'Cotton poplin' },
  variant: null,
  location: { id, code: 'RACK-A1', type: 'rack', path: 'Main store / Rack A1' },
  status: 'available',
  statusReason: null,
  stateKey: 'in_stock',
  segment: null,
  onHand: { value: '12.5', unit: 'MTR' },
  reserved: null,
  availableToPromise: null,
  lot: null,
  handlingUnit: null,
  lastMovementAt: '2026-11-25T09:30:00Z',
};

describe('inventory read contract', () => {
  it('INV-T02 TC1 keeps quantities exact: no numbers, at most 6 decimals, no negatives except in the ledger', () => {
    expect(quantitySchema.safeParse({ value: 12.5, unit: 'MTR' }).success).toBe(false);
    expect(quantitySchema.parse({ value: '12.5', unit: 'MTR' })).toEqual({
      value: '12.5',
      unit: 'MTR',
    });
    expect(quantitySchema.safeParse({ value: '1.1234567', unit: 'MTR' }).success).toBe(false);
    expect(quantitySchema.safeParse({ value: '-1', unit: 'MTR' }).success).toBe(false);
    expect(quantitySchema.safeParse({ value: '007.5', unit: 'MTR' }).success).toBe(false);
    expect(quantitySchema.parse({ value: '0.5', unit: 'MTR' }).value).toBe('0.5');
    expect(signedQuantitySchema.parse({ value: '-1', unit: 'MTR' }).value).toBe('-1');
  });

  it('INV-T02 TC2 bounds paging: 501 rows is refused and a missing page size is 50', () => {
    expect(stockQuerySchema.safeParse({ pageSize: 501 }).success).toBe(false);
    expect(stockQuerySchema.parse({}).pageSize).toBe(50);
    expect(ledgerQuerySchema.parse({ itemId: id }).pageSize).toBe(50);
  });

  it('#77 TC1 accepts a location type on a stock query and refuses an empty one', () => {
    expect(stockQuerySchema.parse({ locationType: 'quality' }).locationType).toBe('quality');
    expect(stockQuerySchema.safeParse({ locationType: '' }).success).toBe(false);
  });

  it('#77 TC2 still accepts a stock query without a location type', () => {
    expect(stockQuerySchema.parse({ search: 'cotton' }).locationType).toBeUndefined();
  });

  it('INV-T02 TC3 lets a stock line leave reserved, lot, handling unit, segment and reason empty', () => {
    expect(stockLineSchema.safeParse(stockLineWithMissingData).success).toBe(true);
  });

  it('INV-T02 TC4 makes a ledger query ask one question about one stock key or one item', () => {
    expect(ledgerQuerySchema.safeParse({ stockKeyId: id, itemId: id }).success).toBe(false);
    expect(ledgerQuerySchema.safeParse({}).success).toBe(false);
    expect(ledgerQuerySchema.safeParse({ itemId: id }).success).toBe(true);
    expect(
      ledgerQuerySchema.safeParse({ itemId: id, from: '2026-11-20', to: '2026-11-10' }).success,
    ).toBe(false);
    expect(
      ledgerQuerySchema.safeParse({ itemId: id, from: '2026-11-10', to: '2026-11-10' }).success,
    ).toBe(true);
  });

  it('INV-T02 TC5 makes every attribute say whether the supplier or a measurement gave it', () => {
    expect(stockAttributeSchema.safeParse({ code: 'width', value: '150' }).success).toBe(false);
    expect(
      stockAttributeSchema.safeParse({ code: 'width', value: '150', source: 'measured' }).success,
    ).toBe(true);
  });

  it('shares the endpoint paths between the screens and the API', () => {
    expect(inventoryReadPaths.stock).toBe('/v1/inventory/stock');
  });

  it('INV-T35a TC1 parses a ledger source document with a null id', () => {
    const row = ledgerRowSchema.parse({
      ...ledgerRowBase,
      sourceDocument: { type: 'cut_order', id: null, code: 'CO-17' },
    });
    expect(row.sourceDocument).toEqual({ type: 'cut_order', id: null, code: 'CO-17' });
  });

  it('INV-T35a TC2 refuses a ledger source document with no code', () => {
    expect(
      ledgerRowSchema.safeParse({
        ...ledgerRowBase,
        sourceDocument: { type: 'cut_order', id: null },
      }).success,
    ).toBe(false);
  });
});

describe('location list', () => {
  it('DEMO-C1 TC8 reads from the path the location command writes to, and accepts an empty list', () => {
    expect(inventoryReadPaths.locations).toBe(inventoryCommandPaths.location);
    expect(locationListSchema.parse({ rows: [] }).rows).toEqual([]);
  });
});
