import { randomUUID } from 'node:crypto';
import type { StockMovedEvent } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { GoodsReceiptOfEvent } from '../domain/goods-receipt-lines';
import type { MasterCodes } from '../domain/outbound-record';

export type EventLine = StockMovedEvent['lines'][number];
type LineEnd = EventLine['from'];

export const branch = { id: randomUUID(), code: 'BR-01' };
export const item = { id: randomUUID(), code: 'item_a' };
export const lot = { id: randomUUID(), code: 'LOT-1' };
export const owner = { id: randomUUID(), code: 'PARTY-1' };
export const rack = { id: randomUUID(), code: 'RACK-01' };
export const dock = { id: randomUUID(), code: 'DOCK-01' };
export const outside = { id: randomUUID(), code: 'VIRTUAL' };

export const masters: MasterCodes = {
  branch,
  items: new Map([[item.id, item.code]]),
  variants: new Map(),
  lots: new Map([[lot.id, lot.code]]),
  parties: new Map([[owner.id, owner.code]]),
  locations: new Map([
    [rack.id, { code: rack.code, virtual: false }],
    [dock.id, { code: dock.code, virtual: false }],
    [outside.id, { code: outside.code, virtual: true }],
  ]),
};

export function endAt(location: { id: string }, overrides: Partial<LineEnd> = {}): LineEnd {
  return {
    stockKeyId: randomUUID(),
    locationId: location.id,
    status: 'available',
    statusReason: null,
    ownerKind: 'own',
    ownerPartyId: null,
    segmentId: null,
    lotId: null,
    serialId: null,
    handlingUnitId: null,
    ...overrides,
  };
}

/** 5 H87 of item A from the dock to the rack, unless the test says otherwise. */
export function lineOf(overrides: Partial<EventLine> = {}): EventLine {
  return {
    lineId: randomUUID(),
    lineNumber: 1,
    itemId: item.id,
    variantId: null,
    from: endAt(dock),
    to: endAt(rack),
    quantity: { value: '5', unit: 'H87' },
    baseQuantity: { value: '5', unit: 'H87' },
    ...overrides,
  };
}

export function eventOf(
  movementType: string,
  lines: EventLine[] = [lineOf()],
  overrides: Partial<StockMovedEvent> = {},
): StockMovedEvent {
  return {
    eventId: randomUUID(),
    occurredAt: '2026-12-21T09:58:00.000Z',
    movementId: randomUUID(),
    commandId: uuidv7(),
    movementType,
    branchId: branch.id,
    businessDate: '2026-12-21',
    reversalOf: null,
    sourceDocument: null,
    reasonCode: null,
    dispositionId: null,
    lines,
    ...overrides,
  };
}

export type ReceiptLine = GoodsReceiptOfEvent['lines'][number];

export function receiptLineOf(overrides: Partial<ReceiptLine> = {}): ReceiptLine {
  return {
    lineNumber: 1,
    itemId: item.id,
    toLocationId: rack.id,
    acceptedQuantity: { value: '5.000000', unit: 'H87' },
    unitCount: 0,
    purchaseOrder: { id: randomUUID(), number: 'PO-00001' },
    purchaseOrderLineId: randomUUID(),
    ...overrides,
  };
}

export function receiptOf(event: StockMovedEvent, lines: ReceiptLine[]): GoodsReceiptOfEvent {
  return {
    id: randomUUID(),
    number: 'GRN-00001',
    movementId: event.movementId,
    supplier: { id: randomUUID(), code: 'SUP-01' },
    lines,
  };
}
