import {
  createItemSchema,
  createItemVariantSchema,
  createMasterPartySchema,
  openingBalanceCommandSchema,
  raiseMaterialRequestCommandSchema,
  saveExpectedReceiptSchema,
  savePurchaseOrderSchema,
  saveSupplierWaitingTermsSchema,
} from '@loomtiq/contracts';
import { Pool } from 'pg';
import { createDatabase, uuidv7 } from '@loomtiq/db';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import { permissionKey } from '@loomtiq/auth';
import { supplierRoleKeys } from '@loomtiq/purchasing';
import { DEFAULT_EDITION } from '../modules/edition';
import { registeredPermissions } from '../permissions';
import { assertNeededGrants, NEEDED_SEED_KEYS } from './grants';
import {
  NUMBER_SERIES,
  RESET_MESSAGE,
  demoPolyBagCartons,
  demoFinishedGoods,
  demoItems,
  demoItemsKeptInUnits,
  demoItemsTrackedByLot,
  demoLocations,
  demoMaterialRequests,
  demoOpenPurchaseOrder,
  demoPurchaseOrders,
  demoRoles,
  demoSuppliers,
  demoWaitingTerms,
} from './seed-data';
import { declaredPackagesOf, demoBusinessDate, demoDatesOf } from './seed-documents';
import { parseSeedArgs, runSeedCli } from './seed-cli';
import { demoOpeningStock, demoOpeningStockB1 } from './seed-opening-stock';
import { demoReceivedRollOrder, demoSampledRollOrder } from './seed-roll-data';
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

const pointLimitKeys = ['quality.standard-limit.view', 'quality.standard-limit.edit'];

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
    for (const order of [
      ...demoPurchaseOrders,
      demoOpenPurchaseOrder,
      demoReceivedRollOrder,
      demoSampledRollOrder,
    ]) {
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
    expect(() => assertNeededGrants(almost, NEEDED_SEED_KEYS)).toThrow(
      /purchasing\.expected-receipt\.edit/,
    );
    await expect(
      seedDemo({
        db: unusedDatabase,
        tenantId: uuidv7(),
        userId: uuidv7(),
        granted: almost,
      }),
    ).rejects.toThrow(/purchasing\.expected-receipt\.edit/);
    expect(() => assertNeededGrants(new Set(NEEDED_SEED_KEYS), NEEDED_SEED_KEYS)).not.toThrow();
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

  it('#1417 TC1 the fabrics are tracked by lot, and every delivery and opening stock of them names one', () => {
    expect([...demoItemsTrackedByLot].sort()).toEqual(['FAB-POP-01', 'FAB-TWL-01', 'FAB-WOV-01']);
    const trackedByLot = new Set<string>(demoItemsTrackedByLot);

    const openingLots = demoOpeningStock.lines
      .filter(({ itemCode }) => trackedByLot.has(itemCode))
      .map((line) => ('lotCode' in line ? line.lotCode : null));
    const announcedLots = [...demoPurchaseOrders, demoReceivedRollOrder, demoSampledRollOrder]
      .flatMap((order) => [...order.lines])
      .filter(({ itemCode }) => trackedByLot.has(itemCode))
      .flatMap((line) =>
        'supplierLotCode' in line
          ? [line.supplierLotCode]
          : declaredPackagesOf(line).map(({ lotCode }) => lotCode),
      );

    expect(openingLots).toEqual(['WOV-LOT-1']);
    expect(announcedLots).toEqual([
      'WOV-LOT-2',
      ...['TWL-LOT-1', 'TWL-LOT-1', 'TWL-LOT-1'],
      ...['TWL-LOT-2', 'TWL-LOT-2', 'TWL-LOT-2'],
      ...Array.from({ length: 10 }, () => 'POP-LOT-1'),
    ]);
  });

  it('HOST-M2 TC2, #1417 TC5: no working role may set tracking dimensions', () => {
    const holders = demoRoles.filter((role) =>
      role.permissionKeys.some((key) => key === 'inventory.tracking-policy.save'),
    );
    expect(holders).toEqual([]);
  });

  const gateGuardKeys = [
    'gate.dock-door.view',
    'gate.dock-slot.view',
    'gate.stop.save',
    'gate.stop.view',
    'gate.visit.edit',
    'gate.visit.save',
    'gate.visit.view',
    'inventory.ship.save',
    'purchasing.expected-receipt.view',
    'shipping.dispatch.view',
    'shipping.gate-out.save',
  ];
  const gateInChargeKeys = ['gate.dock-door.save', 'gate.stop.edit'];

  it('DEMO-T05 TC1 #2022 TC1: the gate guard holds exactly the gate keys, the expected-receipt view and the gate-out keys, all registered', () => {
    const guard = demoRoles.find((role) => role.code === 'gate-guard');
    expect(guard?.name).toBe('Gate guard');
    expect([...(guard?.permissionKeys ?? [])].sort()).toEqual(gateGuardKeys);
    const registered = new Set(registeredPermissions.map(permissionKey));
    expect(guard?.permissionKeys.filter((key) => !registered.has(key))).toEqual([]);
  });

  it('#2022 TC2 the gate supervisor holds the keys of the guard, turns away and keeps the doors', () => {
    const supervisor = demoRoles.find((role) => role.code === 'gate-supervisor');
    expect(supervisor?.name).toBe('Gate supervisor');
    expect([...(supervisor?.permissionKeys ?? [])].sort()).toEqual(
      [...gateGuardKeys, ...gateInChargeKeys].sort(),
    );
  });

  it('#2022 TC3 no other role turns a vehicle away or keeps doors, and the receiving clerk sees them', () => {
    const inCharge = demoRoles.filter((role) =>
      role.permissionKeys.some((key) => gateInChargeKeys.includes(key)),
    );
    expect(inCharge.map((role) => role.code)).toEqual(['gate-supervisor']);
    const seeDoors = demoRoles.filter((role) =>
      role.permissionKeys.some((key) => key === 'gate.dock-door.view'),
    );
    expect(seeDoors.map((role) => role.code)).toEqual([
      'receiving-clerk',
      'gate-guard',
      'gate-supervisor',
    ]);
  });

  it('#2033 TC4 only the receiving clerk books slots, and the gate sees them', () => {
    const slotRoles = demoRoles.filter((role) =>
      role.permissionKeys.some((key) => key.startsWith('gate.dock-slot.')),
    );
    expect(slotRoles.map((role) => role.code)).toEqual([
      'receiving-clerk',
      'gate-guard',
      'gate-supervisor',
    ]);
    const slotKeysOf = (code: string) =>
      demoRoles
        .find((role) => role.code === code)
        ?.permissionKeys.filter((key) => key.startsWith('gate.dock-slot.'));
    expect(slotKeysOf('receiving-clerk')).toEqual([
      'gate.dock-slot.view',
      'gate.dock-slot.save',
      'gate.dock-slot.edit',
      'gate.dock-slot.cancel',
    ]);
    expect(slotKeysOf('gate-guard')).toEqual(['gate.dock-slot.view']);
    expect(slotKeysOf('gate-supervisor')).toEqual(['gate.dock-slot.view']);
  });

  it('#2022 TC6 #2033 TC7 a supplier holds no key of the stops, the doors or the slots', () => {
    expect(
      supplierRoleKeys.filter((key) => /^gate\.(stop|dock-door|dock-slot)\./.test(key)),
    ).toEqual([]);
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
      'purchasing.expected-receipt.edit',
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

  it('#963 TC4 a fresh seed gives the inspector both inspection keys, registered', () => {
    const inspector = demoRoles.find((role) => role.code === 'quality-inspector');
    expect(inspector?.permissionKeys).toEqual(
      expect.arrayContaining(['quality.inspection.view', 'quality.inspection.save']),
    );
    const registered = new Set(registeredPermissions.map(permissionKey));
    expect(
      ['quality.inspection.view', 'quality.inspection.save'].filter((key) => !registered.has(key)),
    ).toEqual([]);
  });

  it('#1260 TC1 a fresh seed lets the quality inspector see and set the point limits', () => {
    const inspector = demoRoles.find((role) => role.code === 'quality-inspector');
    expect(inspector?.permissionKeys).toEqual(expect.arrayContaining(pointLimitKeys));
    const registered = new Set(registeredPermissions.map(permissionKey));
    expect(pointLimitKeys.filter((key) => !registered.has(key))).toEqual([]);
  });

  it('#2068 TC6 a fresh seed has a quality lead who approves, and an inspector who does not', () => {
    const keysOf = (code: string): readonly string[] =>
      demoRoles.find((role) => role.code === code)?.permissionKeys ?? [];
    expect(keysOf('quality-lead')).toEqual(
      expect.arrayContaining([
        'quality.inspection.approve',
        'quality.sampling-plan.view',
        'quality.sampling-plan.edit',
        'quality.inspection.view',
        'quality.disposition.save',
      ]),
    );
    expect(keysOf('quality-inspector')).not.toHaveLength(0);
    expect(keysOf('quality-inspector')).not.toContain('quality.inspection.approve');
  });

  it.each(['receiving-clerk', 'storekeeper'])(
    '#1260 TC2 a fresh seed keeps the point limits from the %s',
    (roleCode) => {
      const role = demoRoles.find(({ code }) => code === roleCode);
      const keys: readonly string[] = role?.permissionKeys ?? [];
      expect(keys).not.toHaveLength(0);
      expect(pointLimitKeys.filter((key) => keys.includes(key))).toEqual([]);
    },
  );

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
      'labelling.printer.view',
      'labelling.reprint.save',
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

  it('FGD-T14 TC3 a fresh seed has the finished-goods store, the finished item in two sizes kept in cartons, and the dispatch series', () => {
    expect(demoLocations).toContainEqual({
      code: 'FG-01',
      name: 'Finished goods store',
      locationType: 'storage',
    });
    expect(NUMBER_SERIES).toContainEqual({ documentType: 'dispatch', template: 'DSP-{seq:5}' });
    expect(NUMBER_SERIES).toContainEqual({ documentType: 'gate_pass', template: 'GP-{seq:5}' });
    const finished = demoItems.find((item) => item.code === demoFinishedGoods.itemCode);
    expect(finished).toMatchObject({ unitCode: 'H87', baseDecimals: 0 });
    expect(demoItemsKeptInUnits).toContain(demoFinishedGoods.itemCode);
    for (const variant of demoFinishedGoods.variants) {
      expect(createItemVariantSchema.safeParse({ itemId: uuidv7(), ...variant }).success).toBe(
        true,
      );
    }
    const variantCodes = demoFinishedGoods.variants.map((variant) => variant.code);
    expect(variantCodes).toEqual(['M', 'L']);
    expect(demoLocations.map((place) => place.code)).toContain(demoFinishedGoods.locationCode);
    expect(
      openingBalanceCommandSchema.safeParse({
        commandId: uuidv7(),
        businessDate: '2026-12-22',
        lines: demoFinishedGoods.cartons.map((carton) => ({
          itemId: uuidv7(),
          variantId: uuidv7(),
          quantity: { value: carton.value, unit: finished?.unitCode },
          toLocationId: uuidv7(),
          status: 'available',
          handlingUnit: { code: carton.code, typeKey: 'carton', parent: null, attributes: [] },
        })),
      }).success,
    ).toBe(true);
    expect(
      demoFinishedGoods.cartons.every((carton) => variantCodes.includes(carton.variantCode)),
    ).toBe(true);
    const { cartonCode, value } = demoFinishedGoods.loose;
    const opened = demoFinishedGoods.cartons.find((carton) => carton.code === cartonCode);
    expect(compareDecimal(value, opened?.value ?? '0')).toBe(-1);
  });

  it('FGD-T14 TC3 the dispatch clerk makes dispatches, the finishing supervisor reports and packs, and neither gates out', () => {
    const keysOf = (code: string): readonly string[] =>
      demoRoles.find((role) => role.code === code)?.permissionKeys ?? [];
    expect([...keysOf('dispatch-clerk')].sort()).toEqual([
      'inventory.stock.view',
      'shipping.dispatch.save',
      'shipping.dispatch.view',
    ]);
    expect([...keysOf('finishing-supervisor')].sort()).toEqual([
      'inventory.ledger.view',
      'inventory.pack.save',
      'inventory.production.save',
      'inventory.stock.view',
    ]);
    expect(keysOf('gate-guard')).toEqual(
      expect.arrayContaining(['shipping.gate-out.save', 'inventory.ship.save']),
    );
    for (const code of ['dispatch-clerk', 'finishing-supervisor']) {
      expect(keysOf(code)).not.toContain('shipping.gate-out.save');
      expect(keysOf(code)).not.toContain('inventory.ship.save');
    }
    expect(keysOf('gate-guard')).not.toContain('shipping.dispatch.save');
    expect(NEEDED_SEED_KEYS).toContain('inventory.unpack.save');
  });

  it('FGD-T14 TC3 the seeded expected receipts name their vehicles, and the poly bag delivery declares cartons that hold its quantity', () => {
    expect(demoPurchaseOrders.map((order) => order.vehicleRef)).toEqual([
      'DHAKA-METRO-TA-1101',
      'DHAKA-METRO-TA-1102',
      'DHAKA-METRO-TA-1103',
      'DHAKA-METRO-TA-1104',
    ]);
    expect(demoItemsKeptInUnits).toContain('BAG-POLY-01');
    const announcedLine = demoPurchaseOrders
      .flatMap((order) => [...order.lines])
      .find((line) => line.itemCode === 'BAG-POLY-01');
    const declared = demoPolyBagCartons.labels.map(() => demoPolyBagCartons.value);
    const declaredTotal = declared.reduce((sum, value) => addDecimal(sum, value), '0');
    expect(compareDecimal(declaredTotal, announcedLine?.value ?? '0')).toBe(0);
    expect(
      saveExpectedReceiptSchema.safeParse({
        commandId: uuidv7(),
        expectedReceiptId: null,
        expectedVersion: null,
        supplierId: uuidv7(),
        expectedArrivalDate: '2026-12-22',
        supplierDocumentRef: 'DN-3',
        vehicleRef: 'DHAKA-METRO-TA-1103',
        replaces: null,
        source: null,
        lines: [
          {
            purchaseOrderLineId: uuidv7(),
            quantity: { value: announcedLine?.value, unit: 'H87' },
            supplierLotCode: null,
            units: demoPolyBagCartons.labels.map((label) => ({
              label,
              typeKey: demoPolyBagCartons.typeKey,
              quantity: { value: demoPolyBagCartons.value, unit: 'H87' },
              attributes: [],
            })),
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('#1035 TC1 two deliveries of an inspected fabric declare three rolls each, with their lengths, that add up to the order line', () => {
    const openRolls = demoPurchaseOrders.find(
      (order) => order.vehicleRef === 'DHAKA-METRO-TA-1104',
    );
    const deliveries = [openRolls, demoReceivedRollOrder];
    const labels: string[] = [];
    for (const delivery of deliveries) {
      const [line] = delivery?.lines ?? [];
      if (!line) {
        throw new Error('A demo roll delivery has no line.');
      }
      expect(demoItems.find((item) => item.code === line.itemCode)).toMatchObject({
        unitCode: 'MTR',
        inspectionRequired: true,
      });
      expect(demoItemsKeptInUnits).toContain(line.itemCode);
      expect(demoOpeningStock.lines.map((row) => row.itemCode)).not.toContain(line.itemCode);
      const rolls = declaredPackagesOf(line);
      expect(rolls).toHaveLength(3);
      const total = rolls.reduce((sum, roll) => addDecimal(sum, roll.quantity.value), '0');
      expect(compareDecimal(total, line.value)).toBe(0);
      for (const roll of rolls) {
        expect(roll).toMatchObject({
          typeKey: 'roll',
          attributes: [
            {
              code: 'actual_length',
              value: roll.quantity.value,
              unit: roll.quantity.unit,
              source: 'supplier',
            },
          ],
        });
        labels.push(roll.label);
      }
    }
    expect(new Set(labels).size).toBe(6);
    const places = new Map<string, string>(
      demoLocations.map((place) => [place.code, place.locationType]),
    );
    expect(places.get(demoReceivedRollOrder.receivedInto.locationCode)).toBe('quality');
  });

  it('#1035 TC1 the needed keys include the ones that receive the rolls and ask for their inspection', () => {
    expect(NEEDED_SEED_KEYS).toEqual(
      expect.arrayContaining([
        'purchasing.goods-receipt.save',
        'inventory.receipt.save',
        'quality.request.save',
      ]),
    );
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

describe('#1446 the demo seed runs for its own industry only', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** A seed that gets past the edition check stops on the tenant's items, before any write. */
  const seedInput = {
    db: unusedDatabase,
    tenantId: uuidv7(),
    userId: uuidv7(),
    granted: new Set(NEEDED_SEED_KEYS),
  };
  const otherEdition = {
    industry: { id: 'industry_a', root: DEFAULT_EDITION.industry.root },
    countries: [],
  };

  it('#1446 TC1 goes past the edition check for apparel', async () => {
    await expect(seedDemo({ ...seedInput, edition: DEFAULT_EDITION })).rejects.toThrow(
      RESET_MESSAGE,
    );
  });

  it('#1446 TC2 refuses another industry before it reads or writes, and names both', async () => {
    await expect(seedDemo({ ...seedInput, edition: otherEdition })).rejects.toThrow(
      /demo seed is for apparel.*industry_a/,
    );
  });

  it('#1446 TC3 the command refuses another industry without asking for a confirmation', async () => {
    // No pack folder of a third industry exists, so the setting alone cannot name one.
    vi.doMock('../modules/edition', async (original) => ({
      ...(await original<typeof import('../modules/edition')>()),
      startingEdition: () => ({ edition: otherEdition }),
    }));
    vi.resetModules();
    const command = await import('./seed-cli');
    vi.doUnmock('../modules/edition');
    const ask = vi.fn(() => Promise.resolve('yes'));
    const terminal = { isTTY: true, log: () => undefined, ask };
    const env = { DATABASE_URL: 'postgresql://unused@127.0.0.1:1/unused' };
    await expect(command.runSeedCli([], env, terminal)).rejects.toThrow(
      /no demo seed for industry_a, only for apparel and paints/,
    );
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([undefined, 'apparel', 'paints'])(
    '#1446 TC1 the command goes on to its confirmation when EDITION is %j',
    async (setting) => {
      const ask = vi.fn(() => Promise.resolve('no'));
      const terminal = { isTTY: true, log: () => undefined, ask };
      const env = { EDITION: setting, DATABASE_URL: 'postgresql://unused@127.0.0.1:1/unused' };
      await expect(runSeedCli([], env, terminal)).rejects.toThrow('Not run.');
      expect(ask).toHaveBeenCalledOnce();
    },
  );

  it('#1446 TC4 a call without an edition is for apparel, whatever EDITION holds', async () => {
    vi.stubEnv('EDITION', 'industry_a');
    await expect(seedDemo(seedInput)).rejects.toThrow(RESET_MESSAGE);
  });
});

describe('#920 printing in the demo seed', () => {
  const keysOf = (roleCode: string) =>
    demoRoles.find((candidate) => candidate.code === roleCode)?.permissionKeys ?? [];

  it('#920 has the pallet series, a storekeeper who prints and a store in-charge who reprints', () => {
    expect(NUMBER_SERIES).toContainEqual({ documentType: 'pallet', template: 'PAL-{seq:6}' });
    expect(keysOf('storekeeper')).toEqual(
      expect.arrayContaining(['labelling.printer.view', 'labelling.print.save']),
    );
    expect(keysOf('storekeeper')).not.toContain('labelling.reprint.save');
    expect(keysOf('store-in-charge')).toContain('labelling.reprint.save');
    expect(keysOf('store-in-charge')).not.toContain('labelling.print.save');
  });
});
