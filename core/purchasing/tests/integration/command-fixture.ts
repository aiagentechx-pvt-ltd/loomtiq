import { and, eq } from 'drizzle-orm';
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { createFiscalYear } from '@loomtiq/periods';
import {
  asUser,
  auditEntryProbe,
  useTestDatabase,
  type SeededBranch,
  type SeededCompany,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import { deriveCommandId, type WriteCaller } from '@loomtiq/write';
import type { DatedCommandOptions, NamedRecord, UnitRecord } from '../../index';
import type { EnteredUnits, EntryDecimals } from '../../application/ports';
import type { PurchasingRequest } from '../../api/request';
import type { PurchasingReadCaller } from '../../application/read-support';
import { permissions } from '../../index';
import { fakePackagePorts } from '../fake-package-ports';
import { FakeGate } from './fake-gate';
import { FakeInventory } from './fake-inventory';

export const database = useTestDatabase();

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
export const ALL_KEYS = permissions.map(permissionKey);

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

/** The home user at the tenant's other branch, with that branch's company. */
export function otherBranch(): Home {
  const at = home();
  const branch = at.tenant.branches.find((candidate) => candidate.id !== at.branch.id);
  const company = at.tenant.companies.find((candidate) => candidate.id === branch?.companyId);
  if (!branch || !company) {
    throw new Error('the fixture needs a second branch');
  }
  return { ...at, branch, company };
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

/** A request of the home user with these keys, at this active branch or none. */
export function requestAt(
  branchId: string | null,
  granted: readonly string[] = ALL_KEYS,
): PurchasingRequest {
  const { user } = home();
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(granted),
      auth: authOf(user),
      activeBranchId: branchId,
    },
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

  lookupByCode = (_tx: AppDatabase, codes: readonly string[]): Promise<NamedRecord[]> => {
    const wanted = new Set(codes.map((code) => code.toLowerCase()));
    return Promise.resolve(
      [...this.records.values()].filter((record) => wanted.has(record.code.toLowerCase())),
    );
  };
}

/** The unit list the tests declare: count units hold whole numbers, the rest six decimals. */
export class UnitList {
  calls = 0;
  private readonly units = new Map<string, UnitRecord>();

  constructor() {
    for (const [code, decimals] of [
      ['H87', 0],
      ['EA', 6],
      ['KG', 6],
      ['KGM', 6],
      ['MTR', 6],
    ] as const) {
      this.add(code, decimals);
    }
  }

  add(code: string, decimals: number, active = true): void {
    this.units.set(code, { code, standardCode: code, decimals, active });
  }

  lookup = (_tx: AppDatabase, codes: readonly string[]): Promise<Map<string, UnitRecord>> => {
    this.calls += 1;
    const found = new Map<string, UnitRecord>();
    const byLower = new Map(
      [...this.units.entries()].map(([code, unit]) => [code.toLowerCase(), unit]),
    );
    for (const code of codes) {
      const unit = byLower.get(code.toLowerCase());
      if (unit) {
        // Key is the code as asked, matching readUnitsByCodes.
        found.set(code, unit);
      }
    }
    return Promise.resolve(found);
  };
}

/** The entry limits of the home branch's external system. Nothing is connected until `connect`. */
export class EntryLimits {
  calls = 0;
  private mappedDecimals: ReadonlyMap<string, number> | null = null;

  /** Connects the home branch to a system that keeps these decimals, by unit code. */
  connect(mappedDecimals: Readonly<Record<string, number>>): this {
    this.mappedDecimals = new Map(Object.entries(mappedDecimals));
    return this;
  }

  private answerFor(branchId: string, unitCode: string): EntryDecimals {
    if (this.mappedDecimals === null || branchId !== home().branch.id) {
      return { kind: 'not_connected' };
    }
    const decimals = this.mappedDecimals.get(unitCode);
    return decimals === undefined ? { kind: 'unit_not_mapped' } : { kind: 'limit', decimals };
  }

  read = (_tx: AppDatabase, asked: EnteredUnits): Promise<ReadonlyMap<string, EntryDecimals>> => {
    this.calls += 1;
    return Promise.resolve(
      new Map(asked.unitCodes.map((code) => [code, this.answerFor(asked.branchId, code)])),
    );
  };
}

/** The business date the fixture host gives every branch. */
export const HOST_BUSINESS_DATE = '2026-12-02';

export function optionsFor(
  at: Home,
  directory: Directory,
  extras: {
    granted?: readonly string[];
    inventory?: FakeInventory;
    units?: UnitList;
    limits?: EntryLimits;
    gate?: FakeGate;
  } = {},
): DatedCommandOptions {
  const {
    granted = ALL_KEYS,
    inventory = new FakeInventory(),
    units = new UnitList(),
    limits = new EntryLimits(),
    gate = new FakeGate(),
  } = extras;
  return {
    branchId: at.branch.id,
    companyId: at.company.id,
    ports: {
      lookupItems: directory.lookup,
      lookupUnits: units.lookup,
      entryDecimals: limits.read,
      lookupSuppliers: directory.lookup,
      lookupItemsByCode: directory.lookupByCode,
      lookupSuppliersByCode: directory.lookupByCode,
      lookupLocations: directory.lookup,
      companyOfBranch: () => Promise.resolve(at.company.id),
      itemsTrackedByLot: (_tx, itemIds) =>
        Promise.resolve(new Map(itemIds.map((id) => [id, false]))),
      ...fakePackagePorts,
      ...gate.ports(),
      ...inventory.ports(),
    },
    granted: new Set(granted),
    businessDate: HOST_BUSINESS_DATE,
  };
}

/**
 * The number series the seed would create: no branch token, so one counter per company. A second
 * company needs a prefix, because a number is unique in the tenant.
 */
export async function createSeries(at: Home, prefix = ''): Promise<void> {
  await asUser(database, at.user, async (tx) => {
    for (const [documentType, template] of [
      ['purchase_order', 'PO-{seq:5}'],
      ['expected_receipt', 'ER-{seq:5}'],
      ['goods_receipt', 'GRN-{seq:5}'],
      ['declared_package', 'PKG-{seq:6}'],
    ] as const) {
      await saveSeries(tx, {
        tenantId: at.tenant.id,
        actorId: at.user.id,
        companyId: at.company.id,
        documentType,
        template: `${prefix}${template}`,
      });
    }
  });
}

/** The home company's financial year from April of this year to March of the next. */
export function createAprilYear(startYear: number) {
  const { tenant, company, user } = home();
  return asUser(database, user, (tx) =>
    createFiscalYear(tx, {
      tenantId: tenant.id,
      companyId: company.id,
      actorId: user.id,
      startMonth: 4,
      startYear,
    }),
  );
}

/** A read caller for this user, with the same fake ports the commands use. */
export function readerFor(
  user: SeededUser,
  directory: Directory,
  businessDateOf?: (branchId: string) => Promise<string>,
): PurchasingReadCaller {
  return {
    activeBranchId: home().branch.id,
    ...(businessDateOf ? { businessDateOf } : {}),
    db: database.app,
    auth: authOf(user),
    resolver: database.resolver,
    ports: optionsFor(home(), directory).ports,
  };
}

export function readAs<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, authOf(user), database.resolver, run);
}

/** One line of an expected receipt that declares no packages. */
export const receiptLine = (purchaseOrderLineId: string, value: string, unit: string) => ({
  purchaseOrderLineId,
  quantity: { value, unit },
  supplierLotCode: null,
  units: [],
});

/** One order line body for an item. */
export function orderLineOf(itemId: string, value: string, unit: string) {
  return {
    lineId: null,
    itemId,
    variantId: null,
    orderedQuantity: { value, unit },
    expectedDate: null,
    unitPrice: null,
    note: null,
  };
}

/** A two-line order body: 0.1 EA and 0.2 KG of one item, unless the lines are overridden. */
export function orderBody(parties: { supplierId: string; itemId: string }, overrides = {}) {
  return {
    commandId: uuidv7(),
    purchaseOrderId: null,
    expectedVersion: null,
    supplierId: parties.supplierId,
    orderDate: '2026-12-01',
    currency: null,
    note: null,
    source: null,
    lines: [orderLineOf(parties.itemId, '0.1', 'EA'), orderLineOf(parties.itemId, '0.2', 'KG')],
    ...overrides,
  };
}

/** Read-only probes of what a nested command leaves behind. */
const receiptProbe = pgSchema('write').table('command_receipt', {
  commandId: uuid('command_id').notNull(),
  commandType: text('command_type').notNull(),
});

/** What the audit rows of one record say a field became, oldest first. */
export function auditedValues(user: SeededUser, entityId: string, fieldName: string) {
  return readAs(user, async (tx) => {
    const rows = await tx
      .select({ after: auditEntryProbe.afterValue })
      .from(auditEntryProbe)
      .where(and(eq(auditEntryProbe.entityId, entityId), eq(auditEntryProbe.fieldName, fieldName)))
      .orderBy(auditEntryProbe.id);
    return rows.map((row) => row.after);
  });
}

/** The command id a packing list preview derives at the home branch, or at the branch given. */
export function packingListCommandId(source: {
  supplierId: string;
  document: string;
  replaces?: string | null;
  branchId?: string;
  /** The financial year of the document, or its calendar year; that of the fixture files when left out. */
  year?: string;
}): string {
  const { supplierId, document, replaces = null, branchId = home().branch.id } = source;
  const { year = '2026' } = source;
  const importKey = `branch:${branchId}:year:${year}:supplier_document:${document}`;
  return deriveCommandId(
    supplierId,
    replaces === null ? importKey : `${importKey}:replaces:${replaces}`,
  );
}

/** Receipts and audit rows now in the database: what a rolled-back command must not leave. */
export function leftBehind(user: SeededUser): Promise<{ receipts: number; audits: number }> {
  return readAs(user, async (tx) => ({
    receipts: (await tx.select().from(receiptProbe)).length,
    audits: (await tx.select().from(auditEntryProbe)).length,
  }));
}
