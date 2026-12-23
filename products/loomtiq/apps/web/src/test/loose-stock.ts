import type { LocationRow, StockLine } from '@loomtiq/contracts';

export const place: LocationRow = {
  id: '0199b2a0-7c31-7abc-8def-770000000001',
  code: 'FG-01',
  name: 'Finished goods',
  type: 'storage',
  path: 'FG-01',
};

/** Stock of one item at `place`, in no carton and no lot. */
export const looseLine: StockLine = {
  stockKeyId: '0199b2a0-7c31-7abc-8def-770000000004',
  item: { id: '0199b2a0-7c31-7abc-8def-770000000005', code: 'item_1', name: 'Item 1' },
  variant: null,
  location: { id: place.id, code: place.code, type: 'storage', path: place.path },
  status: 'available',
  statusReason: null,
  stateKey: 'available',
  segment: null,
  onHand: { value: '100.000000', unit: 'H87' },
  reserved: null,
  availableToPromise: { value: '100.000000', unit: 'H87' },
  lot: null,
  handlingUnit: null,
  lastMovementAt: '2026-12-01T06:00:00.000Z',
};
