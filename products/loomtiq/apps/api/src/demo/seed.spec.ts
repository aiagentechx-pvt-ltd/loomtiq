import {
  createItemSchema,
  createMasterPartySchema,
  saveExpectedReceiptSchema,
  savePurchaseOrderSchema,
  saveSupplierWaitingTermsSchema,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { permissionKey } from '@loomtiq/auth';
import { registeredPermissions } from '../permissions';
import { assertNeededGrants, NEEDED_SEED_KEYS } from './grants';
import {
  demoItems,
  demoOpenPurchaseOrder,
  demoPurchaseOrders,
  demoRoles,
  demoSuppliers,
  demoWaitingTerms,
} from './seed-data';
import { demoBusinessDate, demoDatesOf } from './seed-documents';
import { parseSeedArgs } from './seed-cli';
import { seedDemo } from './seed';

describe('HOST-2 demo seed contracts and grants', () => {
  it('HOST-2 TC2: sample data passes the contracts and PO lines use each item base unit', () => {
    const unitByCode = new Map(demoItems.map((item) => [item.code, item.unitCode]));
    for (const item of demoItems) {
      expect(
        createItemSchema.safeParse({
          code: item.code,
          name: item.name,
          baseUnitId: uuidv7(),
          baseDecimals: item.baseDecimals,
        }).success,
      ).toBe(true);
    }
    for (const supplier of demoSuppliers) {
      expect(createMasterPartySchema.safeParse(supplier).success).toBe(true);
    }

    const fixedToday = '2026-12-05';
    for (const order of [...demoPurchaseOrders, demoOpenPurchaseOrder]) {
      const dates = demoDatesOf(order, fixedToday);
      const lines = order.lines.map((line) => {
        const unit = unitByCode.get(line.itemCode);
        expect(unit).toBeDefined();
        return {
          lineId: null,
          itemId: uuidv7(),
          variantId: null,
          orderedQuantity: { value: line.value, unit },
          expectedDate: dates.arrivalDate,
          unitPrice: { amount: line.unitPrice, currency: 'BDT', unit },
          note: null,
        };
      });
      const parsedOrder = savePurchaseOrderSchema.safeParse({
        commandId: uuidv7(),
        purchaseOrderId: null,
        expectedVersion: null,
        supplierId: uuidv7(),
        orderDate: dates.orderDate,
        currency: 'BDT',
        note: order.note,
        source: null,
        lines,
      });
      expect(parsedOrder.success).toBe(true);

      expect(
        saveExpectedReceiptSchema.safeParse({
          commandId: uuidv7(),
          expectedReceiptId: null,
          expectedVersion: null,
          supplierId: uuidv7(),
          expectedArrivalDate: dates.arrivalDate,
          supplierDocumentRef: null,
          vehicleRef: null,
          replaces: null,
          source: null,
          lines: lines.map((line) => ({
            purchaseOrderLineId: uuidv7(),
            quantity: line.orderedQuantity,
            supplierLotCode: null,
            units: [],
          })),
        }).success,
      ).toBe(true);

      for (const line of order.lines) {
        expect(line.value.length).toBeGreaterThan(0);
        expect(unitByCode.get(line.itemCode)).toBe(
          demoItems.find((item) => item.code === line.itemCode)?.unitCode,
        );
      }
    }
  });

  it('DEMO-T01 TC4: the demo dates follow the branch day, not the UTC day', () => {
    // 20:00 UTC on 4 Dec is 02:00 on 5 Dec in Dhaka (UTC+6).
    const beforeDhakaMidnightUtcYesterday = new Date('2026-12-04T20:00:00Z');
    const today = demoBusinessDate(beforeDhakaMidnightUtcYesterday);
    expect(today).toBe('2026-12-05');
    const [first, second] = demoPurchaseOrders;
    expect(demoDatesOf(first, today).arrivalDate).toBe('2026-12-05');
    expect(demoDatesOf(second, today).arrivalDate).toBe('2026-12-06');
    expect(demoDatesOf(first, today).orderDate < today).toBe(true);

    const afterDhakaMidnight = demoBusinessDate(new Date('2026-12-05T18:30:00Z'));
    expect(afterDhakaMidnight).toBe('2026-12-06');
    expect(demoDatesOf(first, afterDhakaMidnight).arrivalDate).toBe('2026-12-06');
  });

  it('HOST-2 TC3: a grant set missing one needed key is refused by name and writes nothing', async () => {
    const almost = new Set<string>(NEEDED_SEED_KEYS);
    almost.delete('purchasing.expected-receipt.edit');
    expect(() => assertNeededGrants(almost)).toThrow(/purchasing\.expected-receipt\.edit/);
    await expect(
      seedDemo({
        db: null as unknown as AppDatabase,
        tenantId: uuidv7(),
        userId: uuidv7(),
        granted: almost,
      }),
    ).rejects.toThrow(/purchasing\.expected-receipt\.edit/);
    expect(() => assertNeededGrants(new Set(NEEDED_SEED_KEYS))).not.toThrow();
  });

  it('DEMO-T02 TC7: a seeding user without the key that saves roles is stopped, naming it', async () => {
    const withoutRoles = new Set<string>(NEEDED_SEED_KEYS);
    withoutRoles.delete('access.roles.save');
    await expect(
      seedDemo({
        db: null as unknown as AppDatabase,
        tenantId: uuidv7(),
        userId: uuidv7(),
        granted: withoutRoles,
      }),
    ).rejects.toThrow(/access\.roles\.save/);
  });

  it('DEMO-T02 TC3: every key of the three roles is a registered permission', () => {
    const registered = new Set(registeredPermissions.map(permissionKey));
    const unknown = demoRoles.flatMap((role) =>
      role.permissionKeys.filter((key) => !registered.has(key)),
    );
    expect(unknown).toEqual([]);
  });

  it('DEMO-T05 TC1: the gate guard holds exactly the gate keys and the expected-receipt view, all registered', () => {
    const guard = demoRoles.find((role) => role.code === 'gate-guard');
    expect(guard?.name).toBe('Gate guard');
    expect([...(guard?.permissionKeys ?? [])].sort()).toEqual([
      'gate.visit.edit',
      'gate.visit.save',
      'gate.visit.view',
      'purchasing.expected-receipt.view',
    ]);
    const registered = new Set(registeredPermissions.map(permissionKey));
    expect(guard?.permissionKeys.filter((key) => !registered.has(key))).toEqual([]);
  });

  it('DEMO-T02 TC4: the storekeeper puts away but neither receives nor decides; the clerk neither puts away nor decides', () => {
    const keysOf = (code: string): readonly string[] =>
      demoRoles.find((role) => role.code === code)?.permissionKeys ?? [];
    const storekeeper = keysOf('storekeeper');
    const clerk = keysOf('receiving-clerk');
    expect(storekeeper).toContain('inventory.put-away.save');
    for (const key of ['inventory.receipt.save', 'quality.disposition.save']) {
      expect(storekeeper).not.toContain(key);
    }
    for (const key of ['inventory.put-away.save', 'quality.disposition.save']) {
      expect(clerk).not.toContain(key);
    }
  });

  it('#296 TC1: the buyer role holds exactly purchase-order view, save and approve, all registered', () => {
    const buyer = demoRoles.find((role) => role.code === 'buyer');
    expect(buyer?.name).toBe('Buyer');
    expect([...(buyer?.permissionKeys ?? [])].sort()).toEqual([
      'purchasing.purchase-order.approve',
      'purchasing.purchase-order.save',
      'purchasing.purchase-order.view',
    ]);
    const registered = new Set(registeredPermissions.map(permissionKey));
    expect(buyer?.permissionKeys.filter((key) => !registered.has(key))).toEqual([]);
  });

  it('PUR-T08a TC10: the needed keys include the one that voids expected receipts', () => {
    expect(NEEDED_SEED_KEYS).toContain('purchasing.expected-receipt.cancel');
  });

  it('PUR-T37 TC2: a seeding user without the supplier-terms key is stopped, naming it', async () => {
    const withoutTerms = new Set<string>(NEEDED_SEED_KEYS);
    withoutTerms.delete('purchasing.supplier-terms.save');
    await expect(
      seedDemo({
        db: null as unknown as AppDatabase,
        tenantId: uuidv7(),
        userId: uuidv7(),
        granted: withoutTerms,
      }),
    ).rejects.toThrow(/purchasing\.supplier-terms\.save/);
  });

  it('PUR-T37: the demo waiting terms are 5 free minutes and 600.00 BDT an hour for a demo supplier', () => {
    expect(demoSuppliers.map((supplier) => supplier.code)).toContain(demoWaitingTerms.supplierCode);
    const parsed = saveSupplierWaitingTermsSchema.safeParse({
      commandId: uuidv7(),
      businessDate: '2026-12-08',
      supplierId: uuidv7(),
      expectedVersion: null,
      freeMinutes: demoWaitingTerms.freeMinutes,
      ratePerHour: demoWaitingTerms.ratePerHour,
    });
    expect(parsed.success).toBe(true);
    expect(demoWaitingTerms).toMatchObject({
      freeMinutes: 5,
      ratePerHour: { amount: '600.00', currency: 'BDT' },
    });
  });

  it('parses --tenant-id / --user-id / --yes and refuses a lone id', () => {
    const tenant = '019e0000-0000-7000-8000-000000000001';
    const user = '019e0000-0000-7000-8000-000000000002';
    expect(parseSeedArgs(['--tenant-id', tenant, '--user-id', user, '--yes'])).toEqual({
      tenantId: tenant,
      userId: user,
      yes: true,
    });
    expect(parseSeedArgs([])).toEqual({ tenantId: null, userId: null, yes: false });
    expect(parseSeedArgs(['--', '--yes'])).toEqual({ tenantId: null, userId: null, yes: true });
    expect(() => parseSeedArgs(['--org-slug', 'dev'])).toThrow(/Unknown argument/);
  });
});
