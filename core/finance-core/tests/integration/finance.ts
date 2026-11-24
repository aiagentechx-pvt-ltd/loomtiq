import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { useTestDatabase, type SeededTenant, type SeededUser } from '@loomtiq/testing';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import { WhereUsedRegistry, WriteError } from '@loomtiq/write';
import type {
  AccountGroupData,
  AccountGroupType,
  LedgerData,
  LedgerKind,
  PartyData,
  PartyType,
} from '@loomtiq/contracts';
import {
  createAccountGroup,
  createLedger,
  createParty,
  financeCoreWhereUsedProviders,
  type FinanceCaller,
  type FinanceWriteDeps,
} from '../../application';
import { permissions } from '../../domain';

export const database = useTestDatabase();

export const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

export const whereUsed = new WhereUsedRegistry();
whereUsed.register(financeCoreWhereUsedProviders);

/** Every key finance core defines. */
export const allKeys = permissions.map((definition) => permissionKey(definition));

export function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

export function away(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (!tenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

/** The home tenant's two companies. */
export function companies(): { first: string; second: string } {
  const [first, second] = home().companies;
  if (!first || !second) {
    throw new Error('the fixture needs two companies');
  }
  return { first: first.id, second: second.id };
}

export function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

/** A user assigned to one company. */
export function companyUser(companyId: string): SeededUser {
  const found = home().users.company.find(
    (user) => user.assignment.level === 'company' && user.assignment.companyId === companyId,
  );
  if (!found) {
    throw new Error('the fixture needs a company user');
  }
  return found;
}

export function branchUser(): SeededUser {
  const found = home().users.branch[0];
  if (!found) {
    throw new Error('the fixture needs a branch user');
  }
  return found;
}

export function reader(user: SeededUser): FinanceCaller {
  return { db: database.app, auth: authOf(user), resolver: database.resolver };
}

export function writer(user: SeededUser, granted: readonly string[] = allKeys): FinanceWriteDeps {
  return {
    ...reader(user),
    catalogue,
    granted: new Set(granted),
    actor: { type: 'user', id: user.id, label: user.email },
    whereUsed,
  };
}

export function scoped<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, authOf(user), database.resolver, run);
}

/** The error a call fails with, or null when it succeeds. */
export async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (caught: unknown) => caught,
  );
}

export async function expectWrite(promise: Promise<unknown>, code: string, field?: string) {
  const error = await failureOf(promise);
  expect(error).toBeInstanceOf(WriteError);
  const failure = error as WriteError;
  expect(failure.code).toBe(code);
  if (field) {
    expect(failure.fields?.map((entry) => entry.field)).toEqual([field]);
  }
  return failure;
}

export interface Chart {
  readonly companyId: string;
  readonly user: SeededUser;
}

/** The corporate user, working in the first company. */
export function chart(companyId = companies().first): Chart {
  return { companyId, user: home().users.corporate };
}

/** The first group number of each classification used by the helpers below. */
export const sampleGroups = {
  income: { number: '1100000', type: 'DI' as AccountGroupType },
  expense: { number: '2100000', type: 'DE' as AccountGroupType },
  liability: { number: '3200000', type: 'LG' as AccountGroupType },
  asset: { number: '4200000', type: 'AG' as AccountGroupType },
};

export async function makeGroup(
  on: Chart,
  overrides: Partial<{
    number: string;
    name: string;
    groupType: AccountGroupType;
    parentId: string | null;
  }> = {},
): Promise<AccountGroupData> {
  const result = await createAccountGroup(writer(on.user), on.companyId, {
    number: '2100000',
    name: 'Direct expenses',
    groupType: 'DE',
    parentId: null,
    ...overrides,
  });
  return result.data;
}

export async function makeLedger(
  on: Chart,
  groupId: string,
  overrides: Partial<{ kind: LedgerKind; name: string }> = {},
): Promise<LedgerData> {
  const result = await createLedger(writer(on.user), on.companyId, {
    kind: 'general',
    groupId,
    name: 'Yarn consumed',
    ...overrides,
  });
  return result.data;
}

export async function makeParty(
  on: Chart,
  controlAccountId: string,
  overrides: Partial<{ partyType: PartyType; name: string }> = {},
): Promise<PartyData> {
  const result = await createParty(writer(on.user), on.companyId, {
    partyType: 'creditor',
    controlAccountId,
    name: 'Sunrise Yarns',
    ...overrides,
  });
  return result.data;
}

/** A Liability group with a control account, ready for creditors and associates. */
export async function creditorControl(on: Chart): Promise<LedgerData> {
  const group = await makeGroup(on, {
    number: '3200000',
    name: 'Sundry creditors',
    groupType: 'LG',
  });
  return makeLedger(on, group.id, { kind: 'control', name: 'Creditors' });
}

/** An Asset group with a control account, ready for debtors. */
export async function debtorControl(on: Chart): Promise<LedgerData> {
  const group = await makeGroup(on, { number: '4200000', name: 'Sundry debtors', groupType: 'AG' });
  return makeLedger(on, group.id, { kind: 'control', name: 'Debtors' });
}
