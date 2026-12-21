import { eq } from 'drizzle-orm';
import { jsonb, pgSchema, uuid } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AdminDeps, AdminPrincipal } from '../../application/admin';
import type { IdentityDirectory } from '../../application/identity';
import { insertUser } from '../../infra/repository';
import { PRODUCT_KEY } from '../product-key';

const receiptProbe = pgSchema('write').table('command_receipt', {
  commandId: uuid('command_id').primaryKey(),
  result: jsonb('result'),
});

/** The result a command receipt stored, to prove a secret is not in it. */
export function readReceiptResult(
  db: AppDatabase,
  resolver: ScopeResolver,
  receipt: { tenantId: string; commandId: string },
) {
  return withScopedTransaction(
    db,
    { tenantId: receipt.tenantId, userId: uuidv7(), assignment: { level: 'corporate' } },
    resolver,
    async (tx) => {
      const [row] = await tx
        .select({ result: receiptProbe.result })
        .from(receiptProbe)
        .where(eq(receiptProbe.commandId, receipt.commandId));
      return row?.result;
    },
  );
}

/** A corporate administrator of one customer, whose scope is the given branch. */
export function corporateAdministrator(
  tenantId: string,
  granted: ReadonlySet<string>,
  branchId: string,
): AdminPrincipal {
  return {
    loginId: 'EMP-1',
    permissions: granted,
    auth: { tenantId, userId: uuidv7(), assignment: { level: 'corporate' } },
    scope: { branchIds: [branchId], companyIds: [] },
  };
}

const notUsed = () => Promise.reject(new Error('not used'));

/** These tests never reach IAM's login side. */
const unusedIdentity: IdentityDirectory = {
  createLogin: notUsed,
  issueTemporaryPassword: notUsed,
  updateLogin: notUsed,
  discardLogin: notUsed,
  revokeSessions: notUsed,
  disableLogin: notUsed,
  enableLogin: notUsed,
  findLoginUserId: notUsed,
  readPolicy: notUsed,
  savePolicy: notUsed,
  listNotices: notUsed,
  readNotice: notUsed,
  createNotice: notUsed,
  saveNotice: notUsed,
  changePassword: notUsed,
  checkUnlockPassword: notUsed,
  takeSignInEvents: notUsed,
  acknowledgeSignInEvents: notUsed,
  readPasswordChangedAt: notUsed,
  countOtherSessions: notUsed,
  endOtherSessions: notUsed,
  endSignIns: notUsed,
};

/** The host's deps without the floor port. */
export function hostDepsWithoutFloor(
  db: AppDatabase,
  catalogue: PermissionCatalogue,
  resolver: ScopeResolver,
): AdminDeps {
  return {
    db,
    catalogue,
    resolver,
    identity: unusedIdentity,
    productKey: PRODUCT_KEY,
    businessToday: () => Promise.resolve('2026-12-17'),
  };
}

/** The audit history of one record of this module, read as the administrator. */
export function readHistory(
  db: AppDatabase,
  resolver: ScopeResolver,
  request: {
    tenantId: string;
    actor: AdminPrincipal;
    entity: string;
    entityId: string;
    /** The branches the record's audit rows carry. Empty reads the rows that name no branch. */
    branchIds?: readonly string[];
  },
) {
  const { tenantId, actor, entity, entityId, branchIds = [] } = request;
  return withAuditedTransaction(
    db,
    { tenantId, userId: actor.auth?.userId ?? '', assignment: { level: 'corporate' } },
    resolver,
    { type: 'user', id: actor.auth?.userId ?? '', label: 'EMP-1' },
    (tx) => listRecordHistory(tx, { module: 'access', entity, entityId, limit: 50 }, branchIds),
  );
}

/** A scope resolver whose every scope is the one given branch. */
export function singleBranchResolver(branchId: string): ScopeResolver {
  return { resolve: () => Promise.resolve({ branchIds: [branchId], companyIds: [] }) };
}

/** A user of the given tenant, made as the tenant's corporate administrator would see it. */
export async function seedPerson(
  db: AppDatabase,
  resolver: ScopeResolver,
  tenantId: string,
): Promise<string> {
  const userId = uuidv7();
  await withScopedTransaction(
    db,
    { tenantId, userId, assignment: { level: 'corporate' } },
    resolver,
    (tx) => insertUser(tx, { tenantId, userId, loginId: `P-${userId}`, displayName: 'Person' }),
  );
  return userId;
}
