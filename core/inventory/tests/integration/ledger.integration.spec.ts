import { and, eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectCheckViolation,
  expectHidden,
  expectPostgres,
  useTestDatabase,
  type AppendOnlyTenantIsolationSubject,
  type SeededTenant,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { upsertItemCopies } from '../../infra/item-copy-repository';
import { internStockKey } from '../../infra/stock-key-repository';
import { movement, movementLine, stockKey, trackingPolicy } from '../../infra/schema';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { sampleItem } from './item-copy-fixtures';
import { tryLedgerMutation } from './ledger-append-only.sql-escape';
import {
  availableOwnKey,
  openKey,
  placeStorageBin,
  seedBin,
  seedItem,
  writeStamp,
} from './stock-seed';

const database = useTestDatabase();
const home = () => homeTenant(database);
const branchOf = tenantBranchId;
const actorAt = tenantBranchUser;

interface KeyPair {
  fromKeyId: string;
  toKeyId: string;
  itemId: string;
}

async function seedKeyPair(
  user: SeededUser,
  branchId: string,
  label: string,
): Promise<KeyPair> {
  const { itemId } = await seedItem(database, user, label);
  const fromKeyId = await openKey(database, user, {
    branchId,
    itemId,
    locationId: await seedBin(database, user, { branchId, code: `${label}_from`.slice(0, 40) }),
  });
  const toKeyId = await openKey(database, user, {
    branchId,
    itemId,
    locationId: await seedBin(database, user, { branchId, code: `${label}_to`.slice(0, 40) }),
  });
  return { fromKeyId, toKeyId, itemId };
}

async function insertMovementRow(
  tx: AppDatabase,
  user: SeededUser,
  input: {
    id?: string;
    branchId: string;
    commandId: string;
    movementType?: string;
    note?: string | null;
    tenantId?: string;
  },
): Promise<string> {
  const id = input.id ?? uuidv7();
  const stamp = writeStamp(user);
  await tx.insert(movement).values({
    id,
    ...stampInsert({ ...stamp, tenantId: input.tenantId ?? stamp.tenantId }),
    branchId: input.branchId,
    movementType: input.movementType ?? 'receipt',
    commandId: input.commandId,
    businessDate: '2026-12-01',
    postedAt: stamp.at,
    sourceDocumentType: null,
    sourceDocumentId: null,
    sourceDocumentCode: null,
    reasonCode: null,
    note: input.note ?? null,
    dispositionId: null,
    postedByName: 'Clerk',
    reversalOf: null,
  });
  return id;
}

async function insertLineRow(
  tx: AppDatabase,
  user: SeededUser,
  input: {
    id?: string;
    branchId: string;
    movementId: string;
    lineNumber: number;
    fromStockKeyId: string;
    toStockKeyId: string;
    quantityValue?: string;
    quantityUnit?: string;
    baseQuantity?: string;
    conversionTier?: string;
    conversionFactor?: string;
    tenantId?: string;
  },
): Promise<string> {
  const id = input.id ?? uuidv7();
  const stamp = writeStamp(user);
  await tx.insert(movementLine).values({
    id,
    ...stampInsert({ ...stamp, tenantId: input.tenantId ?? stamp.tenantId }),
    branchId: input.branchId,
    movementId: input.movementId,
    lineNumber: input.lineNumber,
    fromStockKeyId: input.fromStockKeyId,
    toStockKeyId: input.toStockKeyId,
    quantityValue: input.quantityValue ?? '1',
    quantityUnit: input.quantityUnit ?? 'ea',
    baseQuantity: input.baseQuantity ?? input.quantityValue ?? '1',
    conversionTier: input.conversionTier ?? 'same',
    conversionFactor: input.conversionFactor ?? '1',
  });
  return id;
}

async function storeMovement(input: {
  user: SeededUser;
  branchId: string;
  commandId: string;
  keys: KeyPair;
  lines: ReadonlyArray<{ quantityValue: string; conversionFactor: string }>;
}): Promise<{ movementId: string; lineIds: string[] }> {
  return asUser(database, input.user, async (tx) => {
    const movementId = await insertMovementRow(tx, input.user, {
      branchId: input.branchId,
      commandId: input.commandId,
    });
    const lineIds: string[] = [];
    for (const [index, line] of input.lines.entries()) {
      lineIds.push(
        await insertLineRow(tx, input.user, {
          branchId: input.branchId,
          movementId,
          lineNumber: index + 1,
          fromStockKeyId: input.keys.fromKeyId,
          toStockKeyId: input.keys.toKeyId,
          quantityValue: line.quantityValue,
          baseQuantity: line.quantityValue,
          conversionFactor: line.conversionFactor,
        }),
      );
    }
    return { movementId, lineIds };
  });
}

async function seedLedgerForTenant(
  tx: AppDatabase,
  tenant: SeededTenant,
  label: string,
): Promise<{ movementId: string; lineId: string }> {
  const branch = tenant.branches[0];
  if (!branch) {
    throw new Error('tenant needs a branch');
  }
  const actor = tenant.users.corporate;
  const item = sampleItem({ code: label });
  await upsertItemCopies(tx, tenant.id, [item]);
  const fromLocationId = uuidv7();
  const toLocationId = uuidv7();
  await placeStorageBin(tx, {
    id: fromLocationId,
    tenantId: tenant.id,
    actorId: actor.id,
    branchId: branch.id,
    code: `${label}F`.slice(0, 8),
    name: `${label} from`,
  });
  await placeStorageBin(tx, {
    id: toLocationId,
    tenantId: tenant.id,
    actorId: actor.id,
    branchId: branch.id,
    code: `${label}T`.slice(0, 8),
    name: `${label} to`,
  });
  const stamp = {
    tenantId: tenant.id,
    actorId: actor.id,
    at: new Date(),
    version: 1,
  };
  const fromKey = await internStockKey(
    tx,
    stamp,
    availableOwnKey({ branchId: branch.id, itemId: item.id, locationId: fromLocationId }),
  );
  const toKey = await internStockKey(
    tx,
    stamp,
    availableOwnKey({ branchId: branch.id, itemId: item.id, locationId: toLocationId }),
  );
  const user = { ...actor, tenantId: tenant.id };
  const movementId = await insertMovementRow(tx, user, {
    branchId: branch.id,
    commandId: uuidv7(),
    note: label,
  });
  const lineId = await insertLineRow(tx, user, {
    branchId: branch.id,
    movementId,
    lineNumber: 1,
    fromStockKeyId: fromKey.id,
    toStockKeyId: toKey.id,
    quantityUnit: 'ea',
  });
  return { movementId, lineId };
}

function trackingPolicySubject(): TenantIsolationSubject {
  return {
    name: 'inventory.tracking_policy',
    schema: 'inventory',
    table: 'tracking_policy',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const item = sampleItem({ code: 'ISO-TP' });
      await upsertItemCopies(tx, tenant.id, [item]);
      const id = uuidv7();
      const actor = tenant.users.corporate;
      await tx.insert(trackingPolicy).values({
        id,
        ...stampInsert({
          tenantId: tenant.id,
          actorId: actor.id,
          at: new Date(),
          version: 1,
        }),
        itemId: item.id,
        inspectionRequired: false,
      });
      return id;
    },
    readById: async (tx, id) => {
      const rows = await tx
        .select()
        .from(trackingPolicy)
        .where(eq(trackingPolicy.id, id))
        .limit(1);
      return rows[0] ?? null;
    },
    updateById: async (tx, id) =>
      (
        await tx
          .update(trackingPolicy)
          .set({ inspectionRequired: true })
          .where(eq(trackingPolicy.id, id))
          .returning({ id: trackingPolicy.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      const item = sampleItem({ code: 'FOR-TP' });
      await upsertItemCopies(tx, victim.id, [item]);
      const actor = victim.users.corporate;
      await tx.insert(trackingPolicy).values({
        id: uuidv7(),
        ...stampInsert({
          tenantId: victim.id,
          actorId: actor.id,
          at: new Date(),
          version: 1,
        }),
        itemId: item.id,
        inspectionRequired: true,
      });
    },
  };
}

defineTenantIsolation(trackingPolicySubject());

function movementSubject(): AppendOnlyTenantIsolationSubject {
  return {
    name: 'inventory.movement',
    schema: 'inventory',
    table: 'movement',
    ownership: 'branch',
    insertOwn: async (tx, tenant) => {
      const seeded = await seedLedgerForTenant(tx, tenant, 'ISO-MV');
      return seeded.movementId;
    },
    readById: async (tx, id) => {
      const rows = await tx.select().from(movement).where(eq(movement.id, id)).limit(1);
      return rows[0] ?? null;
    },
    attemptUpdateById: async (tx, id) =>
      (
        await tx
          .update(movement)
          .set({ note: 'append-only-probe' })
          .where(eq(movement.id, id))
          .returning({ id: movement.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      await seedLedgerForTenant(tx, victim, 'FOR-MV');
    },
  };
}

function movementLineSubject(): AppendOnlyTenantIsolationSubject {
  return {
    name: 'inventory.movement_line',
    schema: 'inventory',
    table: 'movement_line',
    ownership: 'branch',
    insertOwn: async (tx, tenant) => {
      const seeded = await seedLedgerForTenant(tx, tenant, 'ISO-ML');
      return seeded.lineId;
    },
    readById: async (tx, id) => {
      const rows = await tx.select().from(movementLine).where(eq(movementLine.id, id)).limit(1);
      return rows[0] ?? null;
    },
    attemptUpdateById: async (tx, id) =>
      (
        await tx
          .update(movementLine)
          .set({ quantityUnit: 'zz' })
          .where(eq(movementLine.id, id))
          .returning({ id: movementLine.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      await seedLedgerForTenant(tx, victim, 'FOR-ML');
    },
  };
}

defineAppendOnlyTenantIsolation(movementSubject());
defineAppendOnlyTenantIsolation(movementLineSubject());

describe('inventory ledger', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-T13 TC1 stores a movement and two lines with exact quantities', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchOf(tenant, 0);
    const keys = await seedKeyPair(user, branch, 'LEDGER');
    const commandId = uuidv7();
    const { movementId, lineIds } = await storeMovement({
      user,
      branchId: branch,
      commandId,
      keys,
      lines: [
        { quantityValue: '0.1', conversionFactor: '1' },
        { quantityValue: '0.2', conversionFactor: '1.5' },
      ],
    });
    const header = await asUser(database, user, async (tx) => {
      const rows = await tx.select().from(movement).where(eq(movement.id, movementId)).limit(1);
      return rows[0];
    });
    expect(header).toMatchObject({
      id: movementId,
      version: 1,
      movementType: 'receipt',
      commandId,
      businessDate: '2026-12-01',
      postedByName: 'Clerk',
      createdBy: user.id,
      updatedBy: user.id,
    });
    expect(header?.postedAt).toBeInstanceOf(Date);
    const lines = await asUser(database, user, (tx) =>
      tx
        .select()
        .from(movementLine)
        .where(eq(movementLine.movementId, movementId))
        .orderBy(movementLine.lineNumber),
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      id: lineIds[0],
      version: 1,
      lineNumber: 1,
      quantityValue: '0.100000',
      quantityUnit: 'ea',
      baseQuantity: '0.100000',
      conversionTier: 'same',
      conversionFactor: '1.000000000000',
    });
    expect(lines[1]).toMatchObject({
      id: lineIds[1],
      lineNumber: 2,
      quantityValue: '0.200000',
      conversionFactor: '1.500000000000',
    });
  });

  it('INV-T13 TC2 refuses a duplicate command_id in the same tenant', async () => {
    const tenant = home();
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('fixture needs a second tenant');
    }
    const user = tenant.users.corporate;
    const other = otherTenant.users.corporate;
    const branch = branchOf(tenant, 0);
    const otherBranch = branchOf(otherTenant, 0);
    const keys = await seedKeyPair(user, branch, 'CMD');
    const commandId = uuidv7();
    await storeMovement({
      user,
      branchId: branch,
      commandId,
      keys,
      lines: [{ quantityValue: '1', conversionFactor: '1' }],
    });
    await expectPostgres('23505', () =>
      asUser(database, user, (tx) =>
        insertMovementRow(tx, user, { branchId: branch, commandId }),
      ),
    );
    await asUser(database, other, (tx) =>
      insertMovementRow(tx, other, { branchId: otherBranch, commandId }),
    );
  });

  it('INV-T13 TC3 refuses bad movement and line values', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchOf(tenant, 0);
    const keys = await seedKeyPair(user, branch, 'CHK');
    const movementId = await asUser(database, user, (tx) =>
      insertMovementRow(tx, user, { branchId: branch, commandId: uuidv7() }),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        insertMovementRow(tx, user, {
          branchId: branch,
          commandId: uuidv7(),
          movementType: 'loan',
        }),
      ),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: branch,
          movementId,
          lineNumber: 1,
          fromStockKeyId: keys.fromKeyId,
          toStockKeyId: keys.toKeyId,
          quantityValue: '0',
        }),
      ),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: branch,
          movementId,
          lineNumber: 1,
          fromStockKeyId: keys.fromKeyId,
          toStockKeyId: keys.toKeyId,
          quantityValue: '-1',
        }),
      ),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: branch,
          movementId,
          lineNumber: 1,
          fromStockKeyId: keys.fromKeyId,
          toStockKeyId: keys.toKeyId,
          conversionTier: 'other',
        }),
      ),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: branch,
          movementId,
          lineNumber: 1,
          fromStockKeyId: keys.fromKeyId,
          toStockKeyId: keys.toKeyId,
          conversionFactor: '0',
        }),
      ),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: branch,
          movementId,
          lineNumber: 1,
          fromStockKeyId: keys.fromKeyId,
          toStockKeyId: keys.fromKeyId,
        }),
      ),
    );
    await expectPostgres('23514', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: branch,
          movementId,
          lineNumber: 0,
          fromStockKeyId: keys.fromKeyId,
          toStockKeyId: keys.toKeyId,
        }),
      ),
    );
  });

  it('INV-T13 TC4 refuses foreign keys and duplicate line numbers', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const firstBranch = branchOf(tenant, 0);
    const secondBranch = branchOf(tenant, 1);
    const keys = await seedKeyPair(user, firstBranch, 'FK1');
    const otherKeys = await seedKeyPair(user, secondBranch, 'FK2');
    const movementId = await asUser(database, user, (tx) =>
      insertMovementRow(tx, user, { branchId: firstBranch, commandId: uuidv7() }),
    );
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: firstBranch,
          movementId,
          lineNumber: 1,
          fromStockKeyId: otherKeys.fromKeyId,
          toStockKeyId: keys.toKeyId,
        }),
      ),
    );
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: firstBranch,
          movementId: uuidv7(),
          lineNumber: 1,
          fromStockKeyId: keys.fromKeyId,
          toStockKeyId: keys.toKeyId,
        }),
      ),
    );
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: firstBranch,
          movementId,
          lineNumber: 1,
          fromStockKeyId: uuidv7(),
          toStockKeyId: keys.toKeyId,
        }),
      ),
    );
    await asUser(database, user, (tx) =>
      insertLineRow(tx, user, {
        branchId: firstBranch,
        movementId,
        lineNumber: 1,
        fromStockKeyId: keys.fromKeyId,
        toStockKeyId: keys.toKeyId,
      }),
    );
    await expectPostgres('23505', () =>
      asUser(database, user, (tx) =>
        insertLineRow(tx, user, {
          branchId: firstBranch,
          movementId,
          lineNumber: 1,
          fromStockKeyId: keys.fromKeyId,
          toStockKeyId: keys.toKeyId,
        }),
      ),
    );
  });

  it('INV-T13 TC5 refuses a missing item and a second policy; defaults inspection', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const { itemId } = await seedItem(database, user, 'POL');
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        tx.insert(trackingPolicy).values({
          id: uuidv7(),
          ...stampInsert(writeStamp(user)),
          itemId: uuidv7(),
        }),
      ),
    );
    const id = uuidv7();
    await asUser(database, user, (tx) =>
      tx.insert(trackingPolicy).values({
        id,
        ...stampInsert(writeStamp(user)),
        itemId,
      }),
    );
    const row = await asUser(database, user, async (tx) => {
      const rows = await tx
        .select()
        .from(trackingPolicy)
        .where(eq(trackingPolicy.id, id))
        .limit(1);
      return rows[0];
    });
    expect(row?.inspectionRequired).toBe(false);
    await expectPostgres('23505', () =>
      asUser(database, user, (tx) =>
        tx.insert(trackingPolicy).values({
          id: uuidv7(),
          ...stampInsert(writeStamp(user)),
          itemId,
          inspectionRequired: true,
        }),
      ),
    );
  });

  it('INV-T13 TC6 refuses app updates and deletes; the trigger rejects the admin', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchOf(tenant, 0);
    const keys = await seedKeyPair(user, branch, 'APP');
    await storeMovement({
      user,
      branchId: branch,
      commandId: uuidv7(),
      keys,
      lines: [{ quantityValue: '1', conversionFactor: '1' }],
    });
    expect(await tryLedgerMutation(database.appUrl, 'movement', 'update')).toBe('42501');
    expect(await tryLedgerMutation(database.appUrl, 'movement', 'delete')).toBe('42501');
    expect(await tryLedgerMutation(database.appUrl, 'movement_line', 'update')).toBe('42501');
    expect(await tryLedgerMutation(database.appUrl, 'movement_line', 'delete')).toBe('42501');
    expect(await tryLedgerMutation(database.adminUrl, 'movement', 'update')).toBe('55000');
    expect(await tryLedgerMutation(database.adminUrl, 'movement', 'delete')).toBe('55000');
    expect(await tryLedgerMutation(database.adminUrl, 'movement_line', 'update')).toBe('55000');
    expect(await tryLedgerMutation(database.adminUrl, 'movement_line', 'delete')).toBe('55000');
  });

  it('INV-T13 TC7 refuses deleting a stock key that has a movement line', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const branch = branchOf(tenant, 0);
    const keys = await seedKeyPair(user, branch, 'HOLD');
    await storeMovement({
      user,
      branchId: branch,
      commandId: uuidv7(),
      keys,
      lines: [{ quantityValue: '1', conversionFactor: '1' }],
    });
    await expectPostgres('23001', () =>
      asUser(database, user, (tx) =>
        tx
          .delete(stockKey)
          .where(and(eq(stockKey.id, keys.fromKeyId), eq(stockKey.tenantId, user.tenantId))),
      ),
    );
  });

  it('INV-T13 TC8 hides other-tenant ledger rows and refuses foreign inserts', async () => {
    const tenantA = database.fixture.tenants[0];
    const tenantB = database.fixture.tenants[1];
    if (!tenantA || !tenantB) {
      throw new Error('fixture needs two tenants');
    }
    const actor = tenantA.users.corporate;
    const owner = tenantB.users.corporate;
    const seededB = await asUser(database, owner, (tx) => seedLedgerForTenant(tx, tenantB, 'TB'));
    await expectHidden(database, actor, async (tx) => {
      const rows = await tx
        .select()
        .from(movement)
        .where(eq(movement.id, seededB.movementId))
        .limit(1);
      return rows[0] ?? null;
    });
    await expectHidden(database, actor, async (tx) => {
      const rows = await tx
        .select()
        .from(movementLine)
        .where(eq(movementLine.id, seededB.lineId))
        .limit(1);
      return rows[0] ?? null;
    });
    await expectCheckViolation(() =>
      asUser(database, actor, (tx) => seedLedgerForTenant(tx, tenantB, 'FOR')),
    );
  });

  it('INV-T13 TC9 keeps a branch user out of the other branch movement', async () => {
    const tenant = home();
    const firstUser = actorAt(tenant, 0);
    const secondUser = actorAt(tenant, 1);
    const corporate = tenant.users.corporate;
    const secondBranch = branchOf(tenant, 1);
    const keys = await seedKeyPair(corporate, secondBranch, 'BR');
    const { movementId } = await storeMovement({
      user: corporate,
      branchId: secondBranch,
      commandId: uuidv7(),
      keys,
      lines: [{ quantityValue: '1', conversionFactor: '1' }],
    });
    await expectHidden(database, firstUser, async (tx) => {
      const rows = await tx.select().from(movement).where(eq(movement.id, movementId)).limit(1);
      return rows[0] ?? null;
    });
    await expectCheckViolation(() =>
      asUser(database, firstUser, (tx) =>
        insertMovementRow(tx, firstUser, {
          branchId: secondBranch,
          commandId: uuidv7(),
        }),
      ),
    );
    const seen = await asUser(database, secondUser, async (tx) => {
      const rows = await tx.select().from(movement).where(eq(movement.id, movementId)).limit(1);
      return rows[0] ?? null;
    });
    expect(seen?.id).toBe(movementId);
  });
});
