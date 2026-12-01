import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import {
  asUser,
  useTestDatabase,
  type SeededBranch,
  type SeededCompany,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import type { NamedRecord, PurchasingCommandOptions } from '../../index';
import { permissions } from '../../index';

export const database = useTestDatabase();

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

export interface Home {
  tenant: SeededTenant;
  company: SeededCompany;
  branch: SeededBranch;
  user: SeededUser;
}

export function home(): Home {
  const tenant = database.fixture.tenants[0];
  const company = tenant?.companies[0];
  const branch = tenant?.branches.find((candidate) => candidate.companyId === company?.id);
  if (!tenant || !company || !branch) {
    throw new Error('the fixture needs a tenant with a company and a branch');
  }
  return { tenant, company, branch, user: tenant.users.corporate };
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

export async function callerWith(
  user: SeededUser,
  granted: readonly string[] = ALL_KEYS,
): Promise<WriteCaller> {
  const auth = authOf(user);
  return {
    db: database.app,
    catalogue,
    resolver: database.resolver,
    auth,
    granted: new Set(granted),
    scope: await database.resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

/** Ids another module would own: a supplier and an item, each active or not. */
export class Directory {
  private readonly records = new Map<string, NamedRecord>();

  add(label: string, active = true): string {
    const id = uuidv7();
    this.records.set(id, { id, code: label, name: label, active });
    return id;
  }

  lookup = (_tx: AppDatabase, ids: readonly string[]): Promise<Map<string, NamedRecord>> => {
    const found = new Map<string, NamedRecord>();
    for (const id of ids) {
      const record = this.records.get(id);
      if (record) {
        found.set(id, record);
      }
    }
    return Promise.resolve(found);
  };
}

export function optionsFor(
  at: Home,
  directory: Directory,
): PurchasingCommandOptions {
  return {
    branchId: at.branch.id,
    companyId: at.company.id,
    granted: new Set(granted),
  };
}

/** The number series the seed would create: no branch token, so one counter per company. */
export async function createSeries(at: Home): Promise<void> {
  await asUser(database, at.user, async (tx) => {
    for (const [documentType, prefix] of [
      ['purchase_order', 'PO'],
      ['expected_receipt', 'ER'],
    ] as const) {
      await saveSeries(tx, {
        tenantId: at.tenant.id,
        actorId: at.user.id,
        companyId: at.company.id,
        documentType,
        template: `${prefix}-{seq:5}`,
      });
    }
  });
}

export function readAs<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, authOf(user), database.resolver, run);
}

    lineId: null,
    variantId: null,
    orderedQuantity: { value, unit },
    expectedDate: null,
    unitPrice: null,
    note: null,
  return {
    commandId: uuidv7(),
    purchaseOrderId: null,
    expectedVersion: null,
    supplierId: parties.supplierId,
    orderDate: '2026-12-01',
    currency: null,
    note: null,
    source: null,
    ...overrides,
  };
}
