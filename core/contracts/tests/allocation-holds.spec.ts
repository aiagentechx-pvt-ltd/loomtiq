import { describe, expect, it } from 'vitest';
import {
  allocationBoardRowSchema,
  allocationHoldSchema,
} from '../src/inventory-allocation-board';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const lotId = '0199b2a0-7c31-7abc-8def-000000000012';

const hold = {
  reservationId: id,
  materialRequestId: secondId,
  number: 'MR-00001',
  item: { id, code: 'FAB-001', name: 'Cotton poplin' },
  lot: { id: lotId, code: 'L-2291' },
  quantity: { value: '12.5', unit: 'MTR' },
  reservedAt: '2026-12-11T08:00:00.000Z',
  reservedBy: { id, name: 'Meena' },
};

const olderRow = {
  requestLineId: id,
  materialRequestId: secondId,
  number: 'MR-1',
  forDocument: null,
  neededBy: '2026-12-15',
  item: { id, code: 'item_a', name: 'Item A' },
  need: { value: '10', unit: 'KGM' },
  allocated: { value: '4', unit: 'KGM' },
  availableToAllocate: { value: '3', unit: 'KGM' },
  waitingOnInspection: { value: '1', unit: 'KGM' },
  gap: { value: '2', unit: 'KGM' },
  coverage: 'short' as const,
};

describe('allocation holds', () => {
  it('#1840 TC1 describes a hold', () => {
    expect(allocationHoldSchema.parse(hold)).toEqual(hold);
  });

  it('#1840 TC2 reads an older row', () => {
    expect(allocationBoardRowSchema.parse(olderRow).policyName).toBeNull();
  });
});
