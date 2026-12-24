import { pgSchema, text } from 'drizzle-orm/pg-core';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7, withTenantTransaction } from '@loomtiq/db';
import { createLocationCommand } from '@loomtiq/inventory';
import { applyOrgSeed, useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { orgScopeResolver } from '@loomtiq/org';
import { seedDemo } from '../demo/seed';
import { commandCaller, freshCatalogue } from '../demo/seed-context';
import { registeredPermissions } from '../permissions';
import { receiptBatchPruner } from '../system/receipt-prune-providers';
import { ReceiptPruner } from '../system/receipt-pruner';

const database = useTestDatabase();
const RETENTION_DAYS = 90;
const MAX_ROWS_PER_TENANT = 10_000;
const MILLISECONDS_PER_DAY = 86_400_000;

/** Read-only probe of the command types that still have a receipt. */
const receiptProbe = pgSchema('write').table('command_receipt', {
  commandType: text('command_type').notNull(),
});

describe('receipt pruning in the host', () => {
  beforeEach(async () => {
    await database.reset();
  });

  /**
   * The demo seed runs its commands through `@loomtiq/write`, so the tenant gets real receipts.
   * It cannot run twice: an organisation's code and name are unique across tenants.
   */
  async function seedReceipts(tenantId: string): Promise<void> {
    await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId,
      userId: uuidv7(),
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
  }

  /** One real command for the second tenant: a stock location at its fixture branch. */
  async function seedOneCommand(tenant: SeededTenant): Promise<void> {
    const branch = tenant.branches[0];
    if (!branch) {
      throw new Error('WRT-R03 needs a fixture branch for the second tenant');
    }
    await applyOrgSeed(database.adminUrl, { tenants: [tenant] });
    const caller = await commandCaller({
      db: database.app,
      catalogue: freshCatalogue(),
      resolver: orgScopeResolver(database.app),
      auth: {
        tenantId: tenant.id,
        userId: tenant.users.corporate.id,
        assignment: { level: 'corporate' },
      },
      granted: new Set(registeredPermissions.map(permissionKey)),
      actorLabel: 'receipt prune spec',
    });
    await executeCommand(caller, createLocationCommand({ branchId: branch.id }), {
      commandId: uuidv7(),
      parentId: null,
      locationType: 'storage',
      code: 'STO-B1',
      name: 'Store B1',
    });
  }

  // Row-level detail (expired against fresh at the cut-off) is proven in
  // platform/write's receipt-prune.integration.spec.ts. This spec proves the host's pass.
  it("WRT-R03 TC1 one pass prunes every tenant's expired receipts", async () => {
    const [a, b] = database.fixture.tenants;
    if (!a || !b) {
      throw new Error('WRT-R03 needs two fixture tenants');
    }
    await seedReceipts(a.id);
    await seedOneCommand(b);
    const unknownTenantId = uuidv7();
    const tenants = [a.id, b.id, unknownTenantId];

    const deletedBy = new Map<string, number>();
    function passAt(now: () => Date): ReceiptPruner {
      const prune = receiptBatchPruner(database.app, RETENTION_DAYS, now);
      return new ReceiptPruner({
        tenants: () => Promise.resolve(tenants),
        pruneBatch: async (tenantId, limit) => {
          const count = await prune(tenantId, limit);
          deletedBy.set(tenantId, (deletedBy.get(tenantId) ?? 0) + count);
          return count;
        },
        maxRowsPerTenant: MAX_ROWS_PER_TENANT,
      });
    }
    const afterRetention = () =>
      new Date(Date.now() + (RETENTION_DAYS + 10) * MILLISECONDS_PER_DAY);

    expect(await passAt(() => new Date()).runOnce()).toEqual({ deleted: 0, failedTenants: [] });

    const expired = await passAt(afterRetention).runOnce();
    expect(expired.failedTenants).toEqual([]);
    expect(expired.deleted).toBeGreaterThan(0);
    expect(deletedBy.get(a.id)).toBeGreaterThan(0);
    expect(deletedBy.get(b.id)).toBeGreaterThan(0);
    expect(deletedBy.get(unknownTenantId) ?? 0).toBe(0);

    deletedBy.clear();
    expect(await passAt(afterRetention).runOnce()).toEqual({ deleted: 0, failedTenants: [] });
    expect([...deletedBy.values()].every((count) => count === 0)).toBe(true);
  });

  it('#530 TC6 a pass keeps the receipts of expected receipts, which a document can send again', async () => {
    const [tenant] = database.fixture.tenants;
    if (!tenant) {
      throw new Error('#530 TC6 needs a fixture tenant');
    }
    await seedReceipts(tenant.id);
    const afterRetention = new Date(Date.now() + (RETENTION_DAYS + 10) * MILLISECONDS_PER_DAY);
    const pass = await new ReceiptPruner({
      tenants: () => Promise.resolve([tenant.id]),
      pruneBatch: receiptBatchPruner(database.app, RETENTION_DAYS, () => afterRetention),
      maxRowsPerTenant: MAX_ROWS_PER_TENANT,
    }).runOnce();

    const kept = await withTenantTransaction(
      database.app,
      { tenantId: tenant.id, userId: uuidv7(), branchIds: [], companyIds: [] },
      (tx) => tx.selectDistinct({ commandType: receiptProbe.commandType }).from(receiptProbe),
    );
    expect(pass.deleted).toBeGreaterThan(0);
    expect(kept.map((receipt) => receipt.commandType).sort()).toEqual([
      'purchasing.save_expected_receipt',
      'purchasing.submit_expected_receipt',
    ]);
  });
});
