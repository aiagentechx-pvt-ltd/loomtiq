import { permissionKey } from '@loomtiq/auth';
import { coreMovementTypes } from '../domain/movement-type';

describe('inventory permissions', () => {
  it('INV-T14 TC12 keys the receipt like the receipt movement type', () => {
    expect(receiptSave.group).toBe('transaction');
  });
});
