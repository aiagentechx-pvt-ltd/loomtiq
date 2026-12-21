import { describe, expect, it } from 'vitest';
import * as contracts from '../src';
import {
  inventoryEventNames,
  statusChangedEventSchema,
  stockMovedEventSchema,
} from '../src/inventory-events';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const kilos = { value: '6.000000', unit: 'KGM' };

const emptyEnd = {
  stockKeyId: id,
  locationId: id,
  status: 'available',
  statusReason: null,
  ownerKind: 'own',
  ownerPartyId: null,
  segmentId: null,
  lotId: null,
  serialId: null,
  handlingUnitId: null,
};

const consignedEnd = {
  ...emptyEnd,
  ownerKind: 'vendor_consigned',
  ownerPartyId: id,
  lotId: id,
  handlingUnitId: id,
};

const line = {
  lineId: id,
  lineNumber: 1,
  itemId: id,
  variantId: null,
  from: emptyEnd,
  to: emptyEnd,
};

const stockMoved = {
  eventId: id,
  occurredAt: '2026-12-01T09:00:00.000Z',
  movementId: id,
  commandId: id,
  movementType: 'transfer',
  branchId: id,
  businessDate: '2026-12-01',
  reversalOf: null,
  sourceDocument: { type: 'goods_receipt', id, code: 'GR-00001' },
  reasonCode: null,
  dispositionId: null,
  lines: [
    { ...line, quantity: kilos, baseQuantity: kilos },
    {
      ...line,
      lineNumber: 2,
      from: consignedEnd,
      to: consignedEnd,
      quantity: kilos,
      baseQuantity: kilos,
    },
  ],
};

const statusChanged = {
  ...stockMoved,
  movementType: 'status_change',
  lines: [
    {
      ...line,
      to: { ...emptyEnd, status: 'quality_hold', statusReason: 'awaiting_qc' },
      quantity: kilos,
      baseQuantity: kilos,
    },
  ],
};

const withoutKey = (end: Record<string, unknown>, key: string) =>
  Object.fromEntries(Object.entries(end).filter(([name]) => name !== key));

describe('inventory events', () => {
  it('INT-T01 TC1 accepts a stock moved event with own and consigned stock, and a reversal', () => {
    expect(stockMovedEventSchema.safeParse(stockMoved).success).toBe(true);
    expect(stockMovedEventSchema.safeParse({ ...stockMoved, reversalOf: id }).success).toBe(true);
    expect(inventoryEventNames.stockMoved).toBe('inventory.stock_moved.v1');
  });

  it('INT-T01 TC2 accepts a status changed event for a status_change movement', () => {
    expect(statusChangedEventSchema.safeParse(statusChanged).success).toBe(true);
    expect(inventoryEventNames.statusChanged).toBe('inventory.status_changed.v1');
  });

  it.each([
    ['a quantity as a number', { quantity: 6 }],
    ['a quantity without a unit', { quantity: { value: '6.000000' } }],
    ['a status lost', { to: { ...emptyEnd, status: 'lost' } }],
    ['a line end without ownerKind', { to: withoutKey(emptyEnd, 'ownerKind') }],
    ['an ownerKind of Own', { to: { ...emptyEnd, ownerKind: 'Own' } }],
  ])('INT-T01 TC3 rejects %s', (_name, change) => {
    const bad = { ...stockMoved, lines: [{ ...stockMoved.lines[0], ...change }] };
    expect(stockMovedEventSchema.safeParse(bad).success).toBe(false);
  });

  it.each([
    ['empty lines', { lines: [] }],
    ['a business date with a time', { businessDate: '2026-12-01T00:00:00Z' }],
    ['an occurredAt that is not an instant', { occurredAt: '2026-12-01' }],
  ])('INT-T01 TC3 rejects %s', (_name, change) => {
    expect(stockMovedEventSchema.safeParse({ ...stockMoved, ...change }).success).toBe(false);
  });

  it('INT-T01 TC4 holds no personal data in the event, a line or a line end', () => {
    const personal = ['postedBy', 'postedByName', 'userId', 'actorId', 'note'];
    const lineShape = stockMovedEventSchema.shape.lines.element.shape;
    const keys = [
      ...Object.keys(stockMovedEventSchema.shape),
      ...Object.keys(lineShape),
      ...Object.keys(lineShape.from.shape),
      ...Object.keys(lineShape.to.shape),
    ];
    expect(keys.filter((key) => personal.includes(key))).toEqual([]);
  });

  it('INT-T01 TC1 exports the contract from the package index', () => {
    expect(contracts.inventoryEventNames).toBe(inventoryEventNames);
    expect(contracts.stockMovedEventSchema).toBe(stockMovedEventSchema);
    expect(contracts.statusChangedEventSchema).toBe(statusChangedEventSchema);
  });
});
