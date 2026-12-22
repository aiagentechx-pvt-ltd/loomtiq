import {
  createItemSchema,
  createMasterPartySchema,
  openingBalanceCommandSchema,
  raiseMaterialRequestCommandSchema,
  saveExpectedReceiptSchema,
  savePurchaseOrderSchema,
  saveSupplierWaitingTermsSchema,
} from '@loomtiq/contracts';
import { Pool } from 'pg';
import { createDatabase, uuidv7 } from '@loomtiq/db';
import { permissionKey } from '@loomtiq/auth';
import { supplierRoleKeys } from '@loomtiq/purchasing';
import { registeredPermissions } from '../permissions';
import { assertNeededGrants, NEEDED_SEED_KEYS } from './grants';
import {
  NUMBER_SERIES,
  RESET_MESSAGE,
  demoItems,
  demoLocations,
  demoMaterialRequests,
  demoOpenPurchaseOrder,
  demoOpeningStock,
  demoOpeningStockB1,
  demoPurchaseOrders,
  demoRoles,
  demoSuppliers,
  demoWaitingTerms,
} from './seed-data';
import { demoBusinessDate, demoDatesOf } from './seed-documents';
import { parseSeedArgs } from './seed-cli';
import { seedDemo } from './seed';

/** A typed database no test reaches: its pool never connects unless a query runs, and none runs. */
const unusedDatabase = createDatabase(
  new Pool({ connectionString: 'postgresql://unused@127.0.0.1:1/unused' }),
);

vi.mock('@loomtiq/master-data', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/master-data')>()),
  // Every other case stops on its grants before the item read; this one finds a tenant with items.
  readItemFeed: () => Promise.resolve({ rows: [{ code: 'FAB-WOV-01' }] }),
}));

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
        db: unusedDatabase,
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
        db: unusedDatabase,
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

  it('HOST-M2 TC1: the receiving clerk can measure and pack, and the storekeeper can also unpack and nest', () => {
    const keysOf = (code: string) =>
      demoRoles.find((role) => role.code === code)?.permissionKeys ?? [];
    expect(keysOf('receiving-clerk')).toEqual(
      expect.arrayContaining(['inventory.attribute.save', 'inventory.pack.save']),
    );
    expect(keysOf('storekeeper')).toEqual(
      expect.arrayContaining([
        'inventory.pack.save',
        'inventory.unpack.save',
        'inventory.handling-unit.save',
        'inventory.attribute.save',
      ]),
    );
  });

  it('HOST-M2 TC2: no working role may set tracking dimensions', () => {
    const holders = demoRoles.filter((role) =>
      role.permissionKeys.some((key) => key === 'inventory.tracking-policy.save'),
    );
    expect(holders).toEqual([]);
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

  it('SUP-H01 TC3 the supplier role holds exactly the portal role keys, all registered', () => {
    const role = demoRoles.find((candidate) => candidate.code === 'supplier-dispatch');
    expect([...(role?.permissionKeys ?? [])].sort()).toEqual([...supplierRoleKeys].sort());
    const registered = new Set(registeredPermissions.map(permissionKey));
    expect(role?.permissionKeys.filter((key) => !registered.has(key))).toEqual([]);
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

  it('#296 TC1: the buyer role holds the purchase-order keys and the supplier-document keys, all registered', () => {
    const buyer = demoRoles.find((role) => role.code === 'buyer');
    expect(buyer?.name).toBe('Buyer');
    expect([...(buyer?.permissionKeys ?? [])].sort()).toEqual([
      'access.supplier-users.save',
      'purchasing.expected-receipt.save',
      'purchasing.expected-receipt.view',
      'purchasing.gate-pass.save',
      'purchasing.purchase-order.approve',
      'purchasing.purchase-order.save',
      'purchasing.purchase-order.view',
    ]);
    const registered = new Set(registeredPermissions.map(permissionKey));
    expect(buyer?.permissionKeys.filter((key) => !registered.has(key))).toEqual([]);
  });

  it('RCV-T19 TC1 a fresh seed has the gate pass series and the buyer may issue passes', () => {
    expect(NUMBER_SERIES).toContainEqual({ documentType: 'gate_pass', template: 'GP-{seq:5}' });
    const buyer = demoRoles.find((role) => role.code === 'buyer');
    expect(buyer?.permissionKeys).toContain('purchasing.gate-pass.save');
    expect(buyer?.permissionKeys).toContain('purchasing.expected-receipt.save');
  });

  it('INS-T09 TC3 a fresh seed has the inspection place, the storekeeper moves lots to it and the production planner raises requests', () => {
    expect(demoLocations).toContainEqual({
      code: 'INS-01',
      name: 'Inspection area',
      locationType: 'quality',
    });
    const keysOf = (code: string): readonly string[] =>
      demoRoles.find((role) => role.code === code)?.permissionKeys ?? [];
    expect(keysOf('storekeeper')).toEqual(
      expect.arrayContaining([
        'quality.request.view',
        'quality.inspection-move.save',
        'inventory.transfer.save',
      ]),
    );
    const planner = demoRoles.find((role) => role.code === 'production-planner');
    expect(planner?.name).toBe('Production planner');
    expect([...(planner?.permissionKeys ?? [])].sort()).toEqual([
      'inventory.material-request.save',
      'inventory.material-request.view',
      'inventory.stock.view',
    ]);
  });

  it('PUR-T08a TC10: the needed keys include the one that voids expected receipts', () => {
    expect(NEEDED_SEED_KEYS).toContain('purchasing.expected-receipt.cancel');
  });

  it('PUR-T37 TC2: a seeding user without the supplier-terms key is stopped, naming it', async () => {
    const withoutTerms = new Set<string>(NEEDED_SEED_KEYS);
    withoutTerms.delete('purchasing.supplier-terms.save');
    await expect(
      seedDemo({
        db: unusedDatabase,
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

  it('MRI-T20 TC1: the demo has a production place, a request series, opening stock and requests that pass their contracts', () => {
    expect(demoLocations.find((place) => place.code === 'PRD-01')?.locationType).toBe('production');
    expect(NUMBER_SERIES).toContainEqual({
      documentType: 'material_request',
      template: 'MR-{seq:5}',
    });
    const itemCodes = new Set<string>(demoItems.map((item) => item.code));
    const placeCodes = new Set<string>(demoLocations.map((place) => place.code));
    const unitByCode = new Map<string, string>(demoItems.map((item) => [item.code, item.unitCode]));
    const line = (itemCode: string, value: string) => ({
      itemId: uuidv7(),
      variantId: null,
      quantity: { value, unit: unitByCode.get(itemCode) },
    });

    expect(placeCodes.has(demoOpeningStock.locationCode)).toBe(true);
    expect(
      openingBalanceCommandSchema.safeParse({
        commandId: uuidv7(),
        businessDate: '2026-12-08',
        lines: demoOpeningStock.lines.map((row) => ({
          ...line(row.itemCode, row.value),
          toLocationId: uuidv7(),
          status: 'available',
        })),
      }).success,
    ).toBe(true);

    expect(demoMaterialRequests.map((request) => request.forDocument.code)).toEqual([
      'CO-1001',
      'CO-1002',
    ]);
    for (const request of demoMaterialRequests) {
      expect(placeCodes.has(request.toLocationCode)).toBe(true);
      expect(request.lines.every((row) => itemCodes.has(row.itemCode))).toBe(true);
      expect(
        raiseMaterialRequestCommandSchema.safeParse({
          commandId: uuidv7(),
          businessDate: '2026-12-08',
          forDocument: { ...request.forDocument, id: null },
          neededBy: '2026-12-09',
          toLocationId: uuidv7(),
          lines: request.lines.map((row) => line(row.itemCode, row.value)),
        }).success,
      ).toBe(true);
    }
  });

  it('MRI-T20 TC1: the store in-charge allocates and reads but does not issue; the storekeeper issues but does not allocate', () => {
    const keysOf = (code: string): readonly string[] =>
      demoRoles.find((role) => role.code === code)?.permissionKeys ?? [];
    expect([...keysOf('store-in-charge')].sort()).toEqual([
      'inventory.allocation.cancel',
      'inventory.allocation.save',
      'inventory.ledger.view',
      'inventory.material-request.view',
      'inventory.place-rule.save',
      'inventory.place-rule.view',
      'inventory.stock-count.approve',
      'inventory.stock-count.cancel',
      'inventory.stock-count.save',
      'inventory.stock-count.view',
      'inventory.stock.view',
    ]);
    expect(keysOf('storekeeper')).toEqual(
      expect.arrayContaining([
        'inventory.material-request.view',
        'inventory.issue-production.save',
        'inventory.stock-count.view',
        'inventory.stock-count.edit',
      ]),
    );
    expect(keysOf('storekeeper')).not.toContain('inventory.allocation.save');
    expect(keysOf('storekeeper')).not.toContain('inventory.stock-count.approve');
    expect(keysOf('store-in-charge')).not.toContain('inventory.stock-count.edit');
  });

  it('CNT-T13 TC1 a fresh seed has the count series, Store B1 and opening labels there', () => {
    expect(NUMBER_SERIES).toContainEqual({
      documentType: 'stock_count',
      template: 'CNT-{seq:5}',
    });
    expect(demoLocations).toContainEqual({
      code: 'STO-B1',
      name: 'Store B1',
      locationType: 'storage',
    });
    const placeCodes = new Set<string>(demoLocations.map((place) => place.code));
    expect(placeCodes.has(demoOpeningStockB1.locationCode)).toBe(true);
    const unitByCode = new Map<string, string>(demoItems.map((item) => [item.code, item.unitCode]));
    expect(
      openingBalanceCommandSchema.safeParse({
        commandId: uuidv7(),
        businessDate: '2026-12-08',
        lines: demoOpeningStockB1.lines.map((row) => ({
          itemId: uuidv7(),
          variantId: null,
          quantity: { value: row.value, unit: unitByCode.get(row.itemCode) },
          toLocationId: uuidv7(),
          status: 'available',
        })),
      }).success,
    ).toBe(true);
  });

  it('CNT-T13 TC2 the storekeeper counts but does not open or post; the in-charge opens and posts but does not count', () => {
    const keysOf = (code: string): readonly string[] =>
      demoRoles.find((role) => role.code === code)?.permissionKeys ?? [];
    expect(keysOf('storekeeper')).toEqual(
      expect.arrayContaining(['inventory.stock-count.view', 'inventory.stock-count.edit']),
    );
    expect(keysOf('storekeeper')).not.toContain('inventory.stock-count.approve');
    expect(keysOf('store-in-charge')).toEqual(
      expect.arrayContaining([
        'inventory.stock-count.save',
        'inventory.stock-count.approve',
        'inventory.stock-count.cancel',
        'inventory.stock-count.view',
      ]),
    );
    expect(keysOf('store-in-charge')).not.toContain('inventory.stock-count.edit');
  });

  it('MRI-T20 TC1: the needed keys include the ones that post opening stock and raise requests', () => {
    expect(NEEDED_SEED_KEYS).toEqual(
      expect.arrayContaining(['inventory.opening-balance.save', 'inventory.material-request.save']),
    );
  });

  it('MRI-T20 TC4: seeding a tenant that already has items is refused with the demo reset message', async () => {
    await expect(
      seedDemo({
        db: unusedDatabase,
        tenantId: uuidv7(),
        userId: uuidv7(),
        granted: new Set(NEEDED_SEED_KEYS),
      }),
    ).rejects.toThrow(RESET_MESSAGE);
    expect(RESET_MESSAGE).toContain('pnpm demo:reset');
  });
});
