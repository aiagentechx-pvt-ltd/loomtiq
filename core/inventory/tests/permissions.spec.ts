import { permissionKey } from '@loomtiq/auth';
import { coreMovementTypes } from '../domain/movement-type';
import {
  attributeSave,
  handlingUnitSave,
  ledgerView,
  outboxEventSave,
  packSave,
  permissions,
  receiptSave,
  statusChangeSave,
  stockView,
  unpackSave,
} from '../domain/permissions';

function movementKey(type: string): string | undefined {
  return coreMovementTypes.find((candidate) => candidate.key === type)?.permissionKey;
}

describe('inventory permissions', () => {
  it('INV-T14 TC12 keys the receipt like the receipt movement type', () => {
    expect(permissionKey(receiptSave)).toBe(movementKey('receipt'));
    expect(receiptSave.group).toBe('transaction');
  });

  it('INV-T15 TC11 keys the status change like its movement type and lists every key once', () => {
    expect(permissionKey(statusChangeSave)).toBe(movementKey('status_change'));
    const keys = permissions.map(permissionKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(
      expect.arrayContaining([
        'inventory.receipt.save',
        'inventory.status-change.save',
        'inventory.location.save',
        'inventory.place-rule.save',
        'inventory.place-rule.view',
        'inventory.tracking-policy.save',
        'inventory.stock.view',
        'inventory.ledger.view',
      ]),
    );
    expect(stockView.group).toBe('report');
    expect(ledgerView.group).toBe('report');
  });

  it('CNT-T03 TC8 lists the five stock count permission keys on the stock-count menu', () => {
    const keys = permissions.map(permissionKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        'inventory.stock-count.save',
        'inventory.stock-count.edit',
        'inventory.stock-count.approve',
        'inventory.stock-count.cancel',
        'inventory.stock-count.view',
      ]),
    );
  });

  it('INV-T22 TC4 gives every core movement type a unique permission key in the catalogue', () => {
    const catalogueKeys = new Set(permissions.map(permissionKey));
    expect(catalogueKeys.size).toBe(permissions.length);
    for (const type of coreMovementTypes) {
      expect(catalogueKeys.has(type.permissionKey), type.key).toBe(true);
    }
  });

  it('INV-M2-T12 TC7 lists the measured attribute permission as a transaction', () => {
    expect(permissions.map(permissionKey)).toContain('inventory.attribute.save');
    expect(attributeSave.group).toBe('transaction');
  });

  it('INV-M2-T13 TC9 keys pack and unpack like their movement types, as transactions', () => {
    expect(permissionKey(packSave)).toBe(movementKey('pack'));
    expect(permissionKey(unpackSave)).toBe(movementKey('unpack'));
    expect(permissions.map(permissionKey)).toEqual(
      expect.arrayContaining(['inventory.pack.save', 'inventory.unpack.save']),
    );
    expect([packSave.group, unpackSave.group]).toEqual(['transaction', 'transaction']);
  });

  it('INV-M2-T14b TC8 lists putting handling units in one another as a transaction', () => {
    expect(permissions.map(permissionKey)).toContain('inventory.handling-unit.save');
    expect(handlingUnitSave.group).toBe('transaction');
  });

  it('#1337 TC7 keeps the key for deleting outbox events out of every role', () => {
    expect(permissions).toContain(outboxEventSave);
    expect(outboxEventSave.internal).toBe(true);
  });
});
