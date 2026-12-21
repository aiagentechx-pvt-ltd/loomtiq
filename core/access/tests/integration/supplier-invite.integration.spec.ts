import { eq } from 'drizzle-orm';
import { date, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { applyEntitlement, usage } from '@loomtiq/entitlements';
import { useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import { blockExitedUser, type AdminDeps, type AdminPrincipal } from '../../application/admin';
import {
  IdentityDirectoryError,
  type CreateLoginInput,
  type IdentityDirectory,
} from '../../application/identity';
import { inviteSupplierUser } from '../../application/supplier-users';
import type { SupplierDirectory, SupplierParty } from '../../application/suppliers';
import { permissions, supplierUsersSave, userExitEdit } from '../../domain/permissions';
import { appUser, role, rolePermission, scopeAssignment } from '../../infra/schema';
import { PRODUCT_KEY } from '../product-key';

/** The columns of the Workforce employee row the test needs. The table stays in workforce. */
const workforceEmployee = pgSchema('workforce').table('employee', {
  tenantId: uuid('tenant_id').notNull(),
  code: text('code').notNull(),
  status: text('status').notNull(),
  fullName: text('full_name').notNull(),
  designation: text('designation').notNull(),
  id: uuid('id').primaryKey(),
  homeBranchId: uuid('home_branch_id').notNull(),
  companyId: uuid('company_id').notNull(),
  dateOfJoining: date('date_of_joining', { mode: 'string' }).notNull(),
  updatedBy: uuid('updated_by').notNull(),
  createdBy: uuid('created_by').notNull(),
});

const database = useTestDatabase();
const TODAY = '2026-11-22';
const inviteKey = permissionKey(supplierUsersSave);
const portalKeys = ['purchasing.supplier-portal.view', 'purchasing.supplier-portal.save'];
const operator = { id: uuidv7(), label: 'A. Rao' };

/** A branch resolves to itself, every other level to nothing, as the admin specs do. */
const resolver: ScopeResolver = {
  resolve: (auth) =>
    Promise.resolve({
      branchIds: auth.assignment.level === 'branch' ? [auth.assignment.branchId] : [],
      companyIds: [],
    }),
};

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const unused = () => Promise.reject(new Error('This spec does not use that IAM call.'));

/** An IAM that makes and removes logins; the calls this spec does not need refuse. */
class FakeIam implements IdentityDirectory {
  readonly logins = new Map<string, { loginId: string; organizationId: string }>();
  readonly disabled: string[] = [];
  created = 0;

  createLogin(input: CreateLoginInput) {
    const taken = [...this.logins.values()].some(
      (login) =>
        login.organizationId === input.organizationId &&
        login.loginId.toLowerCase() === input.loginId.toLowerCase(),
    );
    if (taken) {
      return Promise.reject(
        new IdentityDirectoryError('employeeCode', 'This login ID is already in use.'),
      );
    }
    const userId = uuidv7();
    this.created += 1;
    this.logins.set(userId, { loginId: input.loginId, organizationId: input.organizationId });
    return Promise.resolve({
      userId,
      temporaryPassword: `TEMP-${this.created}-${userId.slice(-8)}`,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
  }

  discardLogin(userId: string) {
    this.logins.delete(userId);
    return Promise.resolve();
  }

  disableLogin(userId: string) {
    this.disabled.push(userId);
    return Promise.resolve();
  }

  findLoginUserId(input: { organizationId: string; loginId: string }) {
    const found = [...this.logins].find(
      ([, login]) =>
        login.organizationId === input.organizationId &&
        login.loginId.toLowerCase() === input.loginId.toLowerCase(),
    );
    return Promise.resolve(found ? found[0] : null);
  }

  issueTemporaryPassword = unused;
  updateLogin = unused;
  revokeSessions = unused;
  enableLogin = unused;
  readPolicy = unused;
  savePolicy = unused;
  listNotices = unused;
  readNotice = unused;
  createNotice = unused;
  saveNotice = unused;
  changePassword = unused;
  checkUnlockPassword = unused;
  takeSignInEvents = unused;
  acknowledgeSignInEvents = unused;
  readPasswordChangedAt = unused;
  countOtherSessions = unused;
  endOtherSessions = unused;
  endSignIns = unused;
}

describe('a buyer invites a supplier user (SUP-A04)', () => {
  const parties = new Map<string, SupplierParty>();
  const suppliers: SupplierDirectory = {
    supplierOf: (_tx, partyId) => Promise.resolve(parties.get(partyId) ?? null),
    supplierByCode: (_tx, code) =>
      Promise.resolve(
        [...parties.values()].find((party) => party.code.toLowerCase() === code.toLowerCase()) ??
          null,
      ),
  };

  beforeEach(async () => {
    await database.reset();
    parties.clear();
  });

  function scoped<T>(tenantId: string, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
    return withScopedTransaction(
      database.app,
      { tenantId, userId: uuidv7(), assignment: { level: 'corporate' } },
      resolver,
      run,
    );
  }

  async function plan(tenantId: string, features: string[], limits: Record<string, number> = {}) {
    await applyEntitlement(database.app, {
      tenantId,
      operator,
      plan: {
        product: PRODUCT_KEY,
        planCode: 'starter',
        features,
        limits,
        validFrom: '2026-11-01',
        validTo: '2027-10-31',
        state: 'active',
      },
      today: TODAY,
    });
  }

  async function seedRole(tenantId: string, code: string, keys: readonly string[]) {
    const roleId = uuidv7();
    await scoped(tenantId, async (tx) => {
      await tx.insert(role).values({
        id: roleId,
        tenantId,
        code,
        name: code,
        createdBy: roleId,
        updatedBy: roleId,
      });
      for (const key of keys) {
        await tx.insert(rolePermission).values({
          tenantId,
          roleId,
          permissionKey: key,
          createdBy: roleId,
          updatedBy: roleId,
        });
      }
    });
    return roleId;
  }

  /** A tenant with a buyer at branch A, two supplier roles, an active supplier and an inactive one. */
  async function world() {
    const tenantId = uuidv7();
    const buyerId = uuidv7();
    const branchA = uuidv7();
    const branchB = uuidv7();
    await plan(tenantId, ['core', 'portals']);
    const supplierRoleId = await seedRole(tenantId, 'supplier', portalKeys);
    const wideRoleId = await seedRole(tenantId, 'wide', [
      ...portalKeys,
      'purchasing.goods-receipt.save',
    ]);
    const buyerRoleId = await seedRole(tenantId, 'buyer', [inviteKey]);
    await scoped(tenantId, async (tx) => {
      await tx.insert(appUser).values({
        id: buyerId,
        tenantId,
        employeeCode: 'E-BUYER',
        employeeCodeKey: 'e-buyer',
        displayName: 'Buyer',
        createdBy: buyerId,
        updatedBy: buyerId,
      });
      await tx.insert(scopeAssignment).values({
        tenantId,
        userId: buyerId,
        roleId: buyerRoleId,
        level: 'branch',
        branchId: branchA,
        createdBy: buyerId,
        updatedBy: buyerId,
      });
    });
    const partyId = uuidv7();
    const inactivePartyId = uuidv7();
    parties.set(partyId, { id: partyId, code: 'SUP-0001', name: 'Supplier One', active: true });
    parties.set(inactivePartyId, {
      id: inactivePartyId,
      code: 'SUP-0002',
      name: 'Supplier Two',
      active: false,
    });
    return {
      tenantId,
      buyerId,
      branchA,
      branchB,
      supplierRoleId,
      wideRoleId,
      partyId,
      inactivePartyId,
    };
  }

  type World = Awaited<ReturnType<typeof world>>;

  function deps(identity: IdentityDirectory): AdminDeps {
    return {
      db: database.app,
      catalogue,
      resolver,
      identity,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve(TODAY),
      suppliers,
      supplierPortal: { routeKeys: portalKeys, roleKeys: portalKeys },
    };
  }

  /** The buyer at branch A; the keys it holds are the argument. */
  function buyer(w: World, held: readonly string[] = [inviteKey]): AdminPrincipal {
    return {
      loginId: 'E-BUYER',
      permissions: new Set(held),
      auth: {
        tenantId: w.tenantId,
        userId: w.buyerId,
        assignment: { level: 'branch', branchId: w.branchA },
      },
      scope: { branchIds: [w.branchA], companyIds: [] },
    };
  }

  function invitation(w: World, changes: Record<string, unknown> = {}) {
    return {
      commandId: uuidv7(),
      partyId: w.partyId,
      loginId: 'SUP-0001.asha',
      displayName: 'Asha',
      roleId: w.supplierRoleId,
      branchIds: [w.branchA],
      defaultBranchId: w.branchA,
      identityCheck: {
        checkedBy: 'Desk Dev',
        method: 'video-call',
        checkedAt: new Date(Date.now() - 60_000).toISOString(),
      },
      ...changes,
    };
  }

  it('SUP-A04 TC1 a buyer invites a supplier user with its party, branch, seat, audit row and password', async () => {
    const w = await world();
    const identity = new FakeIam();
    const body = invitation(w);

    const result = await inviteSupplierUser(deps(identity), buyer(w), body);

    expect(result).toMatchObject({ commandId: body.commandId, loginId: 'SUP-0001.asha' });
    expect(result.issued?.temporaryPassword).toMatch(/^TEMP-/);
    expect(identity.logins.get(result.userId)).toEqual({
      loginId: 'SUP-0001.asha',
      organizationId: w.tenantId,
    });
    const [user] = await scoped(w.tenantId, (tx) =>
      tx.select().from(appUser).where(eq(appUser.id, result.userId)),
    );
    expect(user).toMatchObject({
      userKind: 'supplier',
      partyId: w.partyId,
      employeeCode: 'SUP-0001.asha',
      defaultBranchId: w.branchA,
      active: true,
    });
    const assignments = await scoped(w.tenantId, (tx) =>
      tx.select().from(scopeAssignment).where(eq(scopeAssignment.userId, result.userId)),
    );
    expect(assignments).toEqual([
      expect.objectContaining({ level: 'branch', branchId: w.branchA, roleId: w.supplierRoleId }),
    ]);
    const seats = await scoped(w.tenantId, (tx) => usage(tx, PRODUCT_KEY, TODAY));
    expect(seats.inUse['named-user']).toBe(1);
    const history = await withAuditedTransaction(
      database.app,
      { tenantId: w.tenantId, userId: w.buyerId, assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: w.buyerId, label: 'E-BUYER' },
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'access', entity: 'app_user', entityId: result.userId, limit: 50 },
          [],
        ),
    );
    const after = (field: string) => history.items.find((item) => item.fieldName === field)?.after;
    expect(after('user_kind')).toBe('supplier');
    expect(after('party_id')).toBe(w.partyId);
    expect(JSON.stringify(history.items)).not.toContain(result.issued?.temporaryPassword ?? 'none');
  });

  const refusals: readonly {
    name: string;
    change: (w: World) => Record<string, unknown>;
    prepare?: (w: World, identity: FakeIam) => Promise<void>;
    refused: Record<string, unknown>;
  }[] = [
    {
      name: 'an inactive party',
      change: (w) => ({ partyId: w.inactivePartyId, loginId: 'SUP-0002.asha' }),
      refused: { refusalCode: 'party_not_active_supplier' },
    },
    {
      name: 'a party that is not a supplier',
      change: () => ({ partyId: uuidv7() }),
      refused: { refusalCode: 'party_not_active_supplier' },
    },
    {
      name: 'a plan without the portals feature',
      change: () => ({}),
      prepare: (w) => plan(w.tenantId, ['core']),
      refused: { refusalCode: 'party_not_active_supplier' },
    },
    {
      name: 'a login without the supplier code',
      change: () => ({ loginId: 'asha' }),
      refused: {
        refusalCode: 'login_id_needs_supplier_code',
        fields: [
          expect.objectContaining({ field: 'loginId', message: expect.stringContaining('asha') }),
        ],
      },
    },
    {
      name: 'a login that is a Workforce employee code',
      change: () => ({ loginId: 'SUP-0001.emp' }),
      prepare: (w) =>
        scoped(w.tenantId, async (tx) => {
          await tx.insert(workforceEmployee).values({
            id: uuidv7(),
            tenantId: w.tenantId,
            code: 'SUP-0001.emp',
            fullName: 'Name of SUP-0001.emp',
            designation: 'Keeper',
            dateOfJoining: '2020-01-01',
            companyId: uuidv7(),
            homeBranchId: uuidv7(),
            status: 'active',
            createdBy: w.buyerId,
            updatedBy: w.buyerId,
          });
        }),
      refused: { refusalCode: 'login_id_is_employee_code' },
    },
    {
      name: 'a role holding purchasing.goods-receipt.save',
      change: (w) => ({ roleId: w.wideRoleId }),
      refused: {
        refusalCode: 'supplier_role_too_wide',
        fields: [
          expect.objectContaining({
            message: expect.stringContaining('purchasing.goods-receipt.save'),
          }),
        ],
      },
    },
    {
      name: 'a branch outside the buyer scope',
      change: (w) => ({ branchIds: [w.branchA, w.branchB] }),
      refused: { code: 'AUTH-006' },
    },
    {
      name: 'a login that is taken',
      change: () => ({}),
      prepare: (w, identity) =>
        identity
          .createLogin({
            organizationId: w.tenantId,
            loginId: 'sup-0001.ASHA',
            name: 'Taken',
            identityCheck: { checkedBy: 'x', method: 'video-call', checkedAt: new Date() },
          })
          .then(() => undefined),
      refused: { code: 'WRITE-001', fields: [expect.objectContaining({ field: 'employeeCode' })] },
    },
    {
      name: 'no seat left',
      change: () => ({ loginId: 'SUP-0001.second' }),
      prepare: async (w, identity) => {
        await plan(w.tenantId, ['core', 'portals'], { 'named-user': 1 });
        await inviteSupplierUser(
          deps(identity),
          buyer(w),
          invitation(w, { loginId: 'SUP-0001.first' }),
        );
      },
      refused: { code: 'ENT-001' },
    },
  ];

  it.each(refusals)(
    'SUP-A04 TC2 $name is refused and leaves no IAM login behind',
    async (refusal) => {
      const w = await world();
      const identity = new FakeIam();
      await refusal.prepare?.(w, identity);
      const logins = identity.logins.size;
      const users = await scoped(w.tenantId, (tx) => tx.select({ id: appUser.id }).from(appUser));

      await expect(
        inviteSupplierUser(deps(identity), buyer(w), invitation(w, refusal.change(w))),
      ).rejects.toMatchObject(refusal.refused);

      expect(identity.logins.size).toBe(logins);
      expect(
        await scoped(w.tenantId, (tx) => tx.select({ id: appUser.id }).from(appUser)),
      ).toHaveLength(users.length);
    },
  );

  it('SUP-A04 TC3 the same command twice returns the same user with no password and no second login', async () => {
    const w = await world();
    const identity = new FakeIam();
    const body = invitation(w);

    const first = await inviteSupplierUser(deps(identity), buyer(w), body);
    const again = await inviteSupplierUser(deps(identity), buyer(w), body);

    expect(again).toEqual({ ...first, issued: null });
    expect(first.issued).not.toBeNull();
    expect(identity.created).toBe(1);
    expect(identity.logins.size).toBe(1);
    const users = await scoped(w.tenantId, (tx) =>
      tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.userKind, 'supplier')),
    );
    expect(users).toHaveLength(1);
    await expect(
      inviteSupplierUser(deps(identity), buyer(w), { ...body, displayName: 'Asha Rao' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(identity.created).toBe(1);
  });

  it('SUP-A04 TC4 a Workforce exit with the same code as a supplier login leaves the supplier user active', async () => {
    const w = await world();
    const identity = new FakeIam();
    const invited = await inviteSupplierUser(deps(identity), buyer(w), invitation(w));
    const systemId = uuidv7();

    const outcome = await blockExitedUser(
      {
        db: database.app,
        catalogue,
        resolver,
        identity,
        auth: { tenantId: w.tenantId, userId: systemId, assignment: { level: 'corporate' } },
        granted: new Set([permissionKey(userExitEdit)]),
        actor: { type: 'system', id: systemId, label: 'system: employment exit' },
      },
      { employeeCode: 'SUP-0001.asha', workforceStatus: 'inactive', eventId: uuidv7() },
    );

    expect(outcome).toEqual({ outcome: 'no-user', iamUserId: null });
    const [user] = await scoped(w.tenantId, (tx) =>
      tx.select().from(appUser).where(eq(appUser.id, invited.userId)),
    );
    expect(user?.active).toBe(true);
    expect(identity.disabled).toEqual([]);
  });

  it('SUP-A04 TC5 a buyer without the invite key is refused with 403 and nothing is made', async () => {
    const w = await world();
    const identity = new FakeIam();

    await expect(
      inviteSupplierUser(deps(identity), buyer(w, ['access.users.save']), invitation(w)),
    ).rejects.toMatchObject({ code: 'AUTH-005', status: 403 });

    expect(identity.created).toBe(0);
  });
});
