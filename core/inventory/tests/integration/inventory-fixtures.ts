import { count } from 'drizzle-orm';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { asUser, type SeededTenant, type SeededUser, type TestDatabase } from '@loomtiq/testing';
import { readBalances } from '../../infra/balance-repository';
import { insertLocation } from '../../infra/location-repository';
import type { balance, movement, movementLine, stockKey } from '../../infra/schema';
import { homeTenant, tenantBranchId } from './branch-fixture';
import { sampleItem, sampleVariant } from './item-copy-fixtures';

let database: TestDatabase | null = null;

/** Each spec file calls `useTestDatabase()` itself and hands the result here. */
export function useFixtureDatabase(current: TestDatabase): void {
  database = current;
}

function db(): TestDatabase {
  if (!database) {
    throw new Error('Call useFixtureDatabase(useTestDatabase()) at the top of the spec file.');
  }
  return database;
}
const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
const GRANTED = new Set([
  'inventory.receipt.save',
  'inventory.put-away.save',
  'inventory.transfer.save',
  'inventory.status-change.save',
  'inventory.issue-production.save',
  'inventory.return-production.save',
  'inventory.location.save',
  'inventory.tracking-policy.save',
]);

export const unitCodeOf = new Map<string, string>();

export const ports = {
  unitCodes: async (_tx: unknown, ids: readonly string[]) =>
    new Map(
      ids.flatMap((id) => (unitCodeOf.has(id) ? [[id, unitCodeOf.get(id) ?? ''] as const] : [])),
    ),
};

const home = (): SeededTenant => homeTenant(db());
export const clerk = (): SeededUser => home().users.corporate;
export const branchId = (index: 0 | 1 = 0) => tenantBranchId(home(), index);

export async function seedItem(options: { unit: string; decimals?: number; active?: boolean }) {
  const item = sampleItem({
    code: `ITEM-${uuidv7().slice(-6)}`,
    baseDecimals: options.decimals ?? 3,
    active: options.active ?? true,
  });
  unitCodeOf.set(item.baseUnitId, options.unit);
  await asUser(db(), clerk(), (tx) =>
    applyItemChange({
      tx,
      tenantId: clerk().tenantId,
      change: { item, variant: sampleVariant(item.id) },
    }),
  );
  return item.id;
}

export async function seedLocation(type: string, onBranch: 0 | 1 = 0) {
  const id = uuidv7();
  await asUser(db(), clerk(), (tx) =>
    insertLocation(tx, {
      id,
      branchId: branchId(onBranch),
      parentId: null,
      locationType: type,
      code: `${type}-${id.slice(-4)}`,
      name: type,
      path: locationPath(null, `${type}-${id.slice(-4)}`),
      tenantId: clerk().tenantId,
      actorId: clerk().id,
      at: new Date(),
    }),
  );
  return id;
}

export async function callerOf(
  user: SeededUser,
  granted: ReadonlySet<string> = GRANTED,
): Promise<WriteCaller> {
  const auth = { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
  return {
    db: db().app,
    catalogue,
    resolver: db().resolver,
    auth,
    granted,
    scope: await db().resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

export async function countRows(
  table: typeof movement | typeof balance | typeof stockKey | typeof movementLine,
) {
  const [row] = await asUser(db(), clerk(), (tx) => tx.select({ total: count() }).from(table));
  return row?.total ?? 0;
}

export async function balanceOf(stockKeyId: string) {
  const [row] = await asUser(db(), clerk(), (tx) => readBalances(tx, [stockKeyId]));
  return row?.onHand;
}
