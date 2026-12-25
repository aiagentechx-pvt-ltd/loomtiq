import { listRecordHistory } from '@loomtiq/audit';
import type { ItemDefinitions } from '@loomtiq/contracts';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  ItemChangeListeners,
  permissions,
  type ItemAdminDeps,
  type ItemDefinitionTopics,
  type MasterDataCaller,
  type MasterDataWriteDeps,
} from '../../index';
import { ItemController } from '../../api/item.controller';
import type { ItemRequest } from '../../api/request';
import { item, itemVariant } from '../../infra/schema';

export const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
export const ALL = permissions.map(permissionKey);

export const UNIT_OK = uuidv7();
export const UNIT_BAD = uuidv7();

export function admin(): SeededUser {
  const user = database.fixture.tenants[0]?.users.corporate;
  if (!user) {
    throw new Error('the fixture needs a corporate user');
  }
  return user;
}

export function otherAdmin(): SeededUser {
  const user = database.fixture.tenants[1]?.users.corporate;
  if (!user) {
    throw new Error('the fixture needs a second tenant');
  }
  return user;
}

export function branchUser(): SeededUser {
  const user = database.fixture.tenants[0]?.users.branch[0];
  if (!user) {
    throw new Error('the fixture needs a branch user');
  }
  return user;
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

export function write(
  user: SeededUser = admin(),
  granted: readonly string[] = ALL,
  listeners?: ItemChangeListeners,
): MasterDataWriteDeps {
  return {
    db: database.app,
    auth: authOf(user),
    resolver: database.resolver,
    catalogue,
    granted: new Set(granted),
    actor: { type: 'user', id: user.id, label: user.email },
    isActiveUnit: async (_tx, unitId) => unitId === UNIT_OK,
    ...(listeners ? { listeners } : {}),
  };
}

/** What the host passes for the item routes, over the test database. */
export function itemAdminDeps(
  definitions: ItemDefinitionTopics,
  definitionsView: ItemDefinitions = { classes: [], attributes: [] },
): ItemAdminDeps {
  const { db, resolver, catalogue: registered, isActiveUnit } = write();
  return {
    db,
    resolver,
    catalogue: registered,
    isActiveUnit,
    definitions,
    definitionsView,
    unitsByCodes: () => Promise.resolve(new Map()),
  };
}

export function itemRoutes(definitions: ItemDefinitionTopics): ItemController {
  return new ItemController(itemAdminDeps(definitions));
}

export function requestOf(user: SeededUser, granted: readonly string[] = ALL): ItemRequest {
  return {
    accessPrincipal: { loginId: user.email, permissions: new Set(granted), auth: authOf(user) },
  };
}

export function reader(
  user: SeededUser = admin(),
  granted: readonly string[] = ALL,
): MasterDataCaller {
  return {
    db: database.app,
    auth: authOf(user),
    resolver: database.resolver,
    granted: new Set(granted),
  };
}

export function scoped<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, authOf(user), database.resolver, run);
}

export async function historyFor(
  user: SeededUser,
  entity: 'item' | 'item_variant',
  entityId: string,
) {
  return scoped(user, (tx) =>
    listRecordHistory(tx, { module: 'master-data', entity, entityId, limit: 50 }, []).then(
      (page) => page.items,
    ),
  );
}

export async function countItems(user: SeededUser): Promise<number> {
  return scoped(user, async (tx) => (await tx.select({ id: item.id }).from(item)).length);
}

export async function countVariants(user: SeededUser): Promise<number> {
  return scoped(
    user,
    async (tx) => (await tx.select({ id: itemVariant.id }).from(itemVariant)).length,
  );
}
