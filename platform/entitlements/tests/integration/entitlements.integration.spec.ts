import { eq } from 'drizzle-orm';
import { AuditSessionError, listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import { createDatabase, createPool, uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  defineTenantIsolation,
  postgresCode,
  useTestDatabase,
  type SeededTenant,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { setEntitlementForTest } from '../../src/application/testing';
import { findEntitlement } from '../../infra/repository';
import { allocation, entitlement } from '../../infra/schema';
import {
  applyEntitlement,
  EntitlementError,
  hasFeature,
  release,
  reserve,
  usage,
  type EntitlementInput,
} from '../../src';

const database = useTestDatabase();
const product = 'loomtiq';
/** The business date the tests run on. Plans start on 2026-01-01. */
const today = '2026-06-15';
const noScope: ScopeResolver = {
  resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }),
};

function authFor(tenant: SeededTenant): VerifiedAuthContext {
  return {
    tenantId: tenant.id,
    userId: tenant.users.corporate.id,
    assignment: { level: 'corporate' },
  };
}

function tenantA(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('missing fixture tenant');
  }
  return tenant;
}

function tenantB(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (!tenant) {
    throw new Error('missing fixture tenant');
  }
  return tenant;
}

/** An audited write session, as the product's `executeWrite` opens one. */
function inTenant<T>(
  run: (tx: AppDatabase) => Promise<T>,
  tenant = tenantA(),
  db: AppDatabase = database.app,
): Promise<T> {
  const userId = tenant.users.corporate.id;
  return withAuditedTransaction(
    db,
    authFor(tenant),
    noScope,
    { type: 'user', id: userId, label: `${userId}@example.com` },
    run,
  );
}

function history(entity: 'entitlement' | 'allocation', entityId: string) {
  return inTenant((tx) =>
    listRecordHistory(tx, { module: 'entitlement', entity, entityId, limit: 100 }, []),
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function plan(change: Partial<EntitlementInput> = {}): EntitlementInput {
  return {
    product,
    planCode: 'starter',
    features: ['core'],
    limits: { 'named-user': 10 },
    validFrom: '2026-01-01',
    validTo: null,
    state: 'active',
    ...change,
  };
}

async function setPlan(change: Partial<EntitlementInput> = {}, tenant = tenantA()) {
  await inTenant((tx) => setEntitlementForTest(tx, plan(change)), tenant);
}

function user(index: number) {
  return { product, kind: 'named-user', subject: `user-${index}`, today };
}

async function openCount(tenant = tenantA()): Promise<number> {
  const rows = await inTenant(
    (tx) => tx.select().from(allocation).where(eq(allocation.kind, 'named-user')),
    tenant,
  );
  return rows.filter((row) => row.releasedAt === null).length;
}

function failureOf(run: Promise<unknown>): Promise<unknown> {
  return run.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('entitlements', () => {
  beforeEach(async () => {
    await database.reset();
  });

  describe('a tenant with no plan row', () => {
    it('has every feature, no limits and an active default plan', async () => {
      const result = await inTenant(async (tx) => ({
        feature: await hasFeature(tx, product, 'food-ops'),
        usage: await usage(tx, product, today),
      }));
      expect(result.feature).toBe(true);
      expect(result.usage).toMatchObject({
        planCode: 'default',
        isDefault: true,
        allFeatures: true,
        limits: {},
        state: 'active',
        blocked: false,
      });
    });

    it('still records units, and lets the same subject in once', async () => {
      await inTenant(async (tx) => {
        for (let index = 0; index < 30; index += 1) {
          await reserve(tx, user(index));
        }
        await reserve(tx, user(0));
      });
      expect(await openCount()).toBe(30);
      expect((await inTenant((tx) => usage(tx, product, today))).inUse).toEqual({
        'named-user': 30,
      });
    });

    it('keeps one open row when requests race for the same subject', async () => {
      await Promise.all([
        inTenant((tx) => reserve(tx, user(1))),
        inTenant((tx) => reserve(tx, user(1))),
        inTenant((tx) => reserve(tx, user(1))),
      ]);
      expect(await openCount()).toBe(1);
    });
  });

  describe('a tenant with a plan', () => {
    it('reports features, limits and usage', async () => {
      await setPlan({ features: ['core', 'portals'], limits: { 'named-user': 3, site: 2 } });
      await inTenant((tx) => reserve(tx, user(1)));
      const result = await inTenant(async (tx) => ({
        core: await hasFeature(tx, product, 'core'),
        portals: await hasFeature(tx, product, 'portals'),
        food: await hasFeature(tx, product, 'food-ops'),
        usage: await usage(tx, product, today),
      }));
      expect(result).toMatchObject({ core: true, portals: true, food: false });
      expect(result.usage).toMatchObject({
        planCode: 'starter',
        isDefault: false,
        allFeatures: false,
        limits: { 'named-user': 3, site: 2 },
        inUse: { 'named-user': 1 },
        validFrom: '2026-01-01',
        validTo: null,
        state: 'active',
        blocked: false,
      });
    });

    it('refuses past the limit with ENT-001 and a plain message', async () => {
      await setPlan({ limits: { 'named-user': 2 } });
      await inTenant(async (tx) => {
        await reserve(tx, user(1));
        await reserve(tx, user(2));
      });
      const failure = await failureOf(inTenant((tx) => reserve(tx, user(3))));
      expect(failure).toBeInstanceOf(EntitlementError);
      expect(failure).toMatchObject({
        code: 'ENT-001',
        limit: 2,
        inUse: 2,
        message: 'Your plan allows 2 named-user, and 2 are in use.',
      });
      expect(await openCount()).toBe(2);
    });

    it('rolls the reservation back with the caller', async () => {
      await setPlan({ limits: { 'named-user': 1 } });
      await failureOf(
        inTenant(async (tx) => {
          await reserve(tx, user(1));
          throw new Error('the caller failed');
        }),
      );
      expect(await openCount()).toBe(0);
      await inTenant((tx) => reserve(tx, user(2)));
      expect(await openCount()).toBe(1);
    });

    it('counts kinds apart and treats a missing kind as unlimited', async () => {
      await setPlan({ limits: { 'named-user': 1 } });
      await inTenant(async (tx) => {
        await reserve(tx, user(1));
        for (let index = 0; index < 5; index += 1) {
          await reserve(tx, { product, kind: 'site', subject: `branch-${index}`, today });
        }
      });
      expect((await inTenant((tx) => usage(tx, product, today))).inUse).toEqual({
        'named-user': 1,
        site: 5,
      });
    });

    it('does not count another tenant or another product', async () => {
      await setPlan({ limits: { 'named-user': 1 } });
      await inTenant((tx) => reserve(tx, user(1)), tenantB());
      await inTenant((tx) =>
        reserve(tx, { product: 'other', kind: 'named-user', subject: 'x', today }),
      );
      await inTenant((tx) => reserve(tx, user(1)));
      expect((await inTenant((tx) => usage(tx, product, today))).inUse).toEqual({
        'named-user': 1,
      });
      expect((await inTenant((tx) => usage(tx, product, today), tenantB())).inUse).toEqual({
        'named-user': 1,
      });
    });
  });

  describe('reserve and release', () => {
    it('reserves the same subject twice as one unit, even at the limit', async () => {
      await setPlan({ limits: { 'named-user': 1 } });
      const first = await inTenant((tx) => reserve(tx, user(1)));
      const again = await inTenant((tx) => reserve(tx, user(1)));
      expect(first.allocated).toBe(true);
      expect(again.allocated).toBe(false);
      expect(await openCount()).toBe(1);
    });

    it('releases once, keeps the row, and frees the seat', async () => {
      await setPlan({ limits: { 'named-user': 1 } });
      await inTenant((tx) => reserve(tx, user(1)));
      const first = await inTenant((tx) => release(tx, user(1)));
      const again = await inTenant((tx) => release(tx, user(1)));
      const never = await inTenant((tx) => release(tx, user(9)));
      expect([first.released, again.released, never.released]).toEqual([true, false, false]);
      const rows = await inTenant((tx) => tx.select().from(allocation));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.releasedAt).toBeInstanceOf(Date);
      await inTenant((tx) => reserve(tx, user(2)));
      expect(await openCount()).toBe(1);
    });

    it('opens a new row when a released subject returns', async () => {
      await setPlan({ limits: { 'named-user': 1 } });
      await inTenant((tx) => reserve(tx, user(1)));
      await inTenant((tx) => release(tx, user(1)));
      await inTenant((tx) => reserve(tx, user(1)));
      const rows = await inTenant((tx) => tx.select().from(allocation));
      expect(rows).toHaveLength(2);
      expect(rows.filter((row) => row.releasedAt === null)).toHaveLength(1);
    });
  });

  describe('suspended and expired plans (E1)', () => {
    it.each([
      ['suspended', { state: 'suspended' as const }],
      ['expired', { state: 'expired' as const }],
      ['past its end date', { validFrom: '2019-01-01', validTo: '2020-01-01' }],
    ])('refuses new units when %s, and keeps features working', async (_name, change) => {
      await setPlan({ features: ['core'], ...change });
      const failure = await failureOf(inTenant((tx) => reserve(tx, user(1))));
      expect(failure).toMatchObject({ code: 'ENT-002' });
      const result = await inTenant(async (tx) => ({
        core: await hasFeature(tx, product, 'core'),
        usage: await usage(tx, product, today),
      }));
      expect(result.core).toBe(true);
      expect(result.usage.blocked).toBe(true);
      // A plan still marked active but past its end date reports the state in force.
      expect(result.usage.state).toBe('state' in change ? change.state : 'expired');
    });

    it('keeps an existing subject and still lets a unit go back', async () => {
      await setPlan({ limits: { 'named-user': 5 } });
      await inTenant((tx) => reserve(tx, user(1)));
      await setPlan({ state: 'suspended' });
      expect((await inTenant((tx) => reserve(tx, user(1)))).allocated).toBe(false);
      expect((await inTenant((tx) => release(tx, user(1)))).released).toBe(true);
    });

    it('uses the date the caller passes', async () => {
      await setPlan({ validTo: '2026-06-30' });
      await inTenant((tx) => reserve(tx, { ...user(1), today: '2026-06-30' }));
      const failure = await failureOf(
        inTenant((tx) => reserve(tx, { ...user(2), today: '2026-07-01' })),
      );
      expect(failure).toMatchObject({ code: 'ENT-002' });
    });

    it('lets a smaller plan keep existing units and blocks new ones', async () => {
      await setPlan({ limits: { 'named-user': 5 } });
      await inTenant(async (tx) => {
        for (let index = 0; index < 5; index += 1) {
          await reserve(tx, user(index));
        }
      });
      await setPlan({ limits: { 'named-user': 2 } });
      expect(await openCount()).toBe(5);
      const failure = await failureOf(inTenant((tx) => reserve(tx, user(9))));
      expect(failure).toMatchObject({ code: 'ENT-001', limit: 2, inUse: 5 });
    });
  });

  describe('concurrency', () => {
    it('lets exactly 10 of 20 parallel reservations take 10 seats', async () => {
      await setPlan({ limits: { 'named-user': 10 } });
      const pool = createPool(database.appUrl);
      const db = createDatabase(pool);
      try {
        const outcomes = await Promise.allSettled(
          Array.from({ length: 20 }, (_, index) =>
            inTenant((tx) => reserve(tx, user(index)), tenantA(), db),
          ),
        );
        const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
        const rejected = outcomes.filter(
          (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
        );
        expect(fulfilled).toHaveLength(10);
        expect(rejected).toHaveLength(10);
        for (const outcome of rejected) {
          expect(outcome.reason).toBeInstanceOf(EntitlementError);
          expect(outcome.reason).toMatchObject({ code: 'ENT-001', limit: 10, inUse: 10 });
        }
      } finally {
        await pool.end();
      }
      expect(await openCount()).toBe(10);
    });

    it('serialises a first reservation, a plan change and a second reservation', async () => {
      const pool = createPool(database.appUrl);
      const db = createDatabase(pool);
      try {
        let reserved!: () => void;
        const firstReserved = new Promise<void>((resolve) => {
          reserved = resolve;
        });
        // T1 takes a unit on a tenant with no plan row and keeps its transaction open.
        const first = inTenant(
          async (tx) => {
            await reserve(tx, user(1));
            reserved();
            await sleep(1000);
          },
          tenantA(),
          db,
        );
        await firstReserved;
        // The operator sets a limit of 1. It must wait for T1, so it counts T1's unit.
        await applyEntitlement(db, {
          tenantId: tenantA().id,
          operator: { id: uuidv7(), label: 'A. Rao' },
          plan: plan({ limits: { 'named-user': 1 } }),
          today,
        });
        // T2 asks for a second unit after the plan is in force.
        const second = await failureOf(inTenant((tx) => reserve(tx, user(2)), tenantA(), db));
        await first;
        expect(second).toMatchObject({ code: 'ENT-001', limit: 1, inUse: 1 });
      } finally {
        await pool.end();
      }
      expect(await openCount()).toBeLessThanOrEqual(1);
    });

    it('lets one of two concurrent plan changes through and refuses the other', async () => {
      const operator = { id: uuidv7(), label: 'A. Rao' };
      await applyEntitlement(database.app, {
        tenantId: tenantA().id,
        operator,
        plan: plan(),
        today,
      });
      const pool = createPool(database.appUrl);
      const db = createDatabase(pool);
      try {
        let unlock!: () => void;
        const gate = new Promise<void>((resolve) => {
          unlock = resolve;
        });
        let locked!: () => void;
        const isLocked = new Promise<void>((resolve) => {
          locked = resolve;
        });
        // Hold the row so both changes read the same version and then wait on the update.
        const holder = inTenant(
          async (tx) => {
            await findEntitlement(tx, tenantA().id, product, true);
            locked();
            await gate;
          },
          tenantA(),
          db,
        );
        await isLocked;
        const change = (planCode: string) =>
          applyEntitlement(db, {
            tenantId: tenantA().id,
            operator,
            plan: plan({ planCode }),
            today,
          });
        const both = Promise.allSettled([change('b'), change('c')]);
        await sleep(1000);
        unlock();
        await holder;
        const outcomes = await both;
        expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
        const rejected = outcomes.filter(
          (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
        );
        expect(rejected).toHaveLength(1);
        expect(rejected[0]?.reason).toMatchObject({ code: 'WRITE-003' });
      } finally {
        await pool.end();
      }
      const rows = await inTenant((tx) => tx.select().from(entitlement));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.version).toBe(3);
    });
  });

  describe('the default row', () => {
    it('is created on the first reservation, keeps the default plan and is audited', async () => {
      await inTenant((tx) => reserve(tx, user(1)));
      const result = await inTenant(async (tx) => ({
        anything: await hasFeature(tx, product, 'anything'),
        usage: await usage(tx, product, today),
      }));
      expect(result.anything).toBe(true);
      expect(result.usage).toMatchObject({
        planCode: 'default',
        isDefault: true,
        allFeatures: true,
        features: [],
        limits: {},
        validFrom: null,
        validTo: null,
        state: 'active',
        inUse: { 'named-user': 1 },
      });
      const rows = await inTenant((tx) => tx.select().from(entitlement));
      expect(rows).toHaveLength(1);
      const row = rows[0];
      if (!row) {
        throw new Error('missing default row');
      }
      expect(row).toMatchObject({ isDefault: true, planCode: 'default', validFrom: null });
      const entries = await history('entitlement', row.id);
      expect(entries.items.map((item) => item.action)).toContain('insert');
      expect(
        entries.items.some((item) => item.fieldName === 'is_default' && item.after === true),
      ).toBe(true);
    });

    it('becomes the applied plan, with the reservation counted', async () => {
      await inTenant((tx) => reserve(tx, user(1)));
      const applied = await applyEntitlement(database.app, {
        tenantId: tenantA().id,
        operator: { id: uuidv7(), label: 'A. Rao' },
        plan: plan({ limits: { 'named-user': 1 } }),
        today,
      });
      expect(applied).toMatchObject({ isDefault: false, version: 2, validFrom: '2026-01-01' });
      const result = await inTenant((tx) => usage(tx, product, today));
      expect(result).toMatchObject({ isDefault: false, inUse: { 'named-user': 1 } });
      const entries = await history('entitlement', applied.id);
      expect(
        entries.items.some(
          (item) =>
            item.action === 'update' &&
            item.fieldName === 'is_default' &&
            item.before === true &&
            item.after === false,
        ),
      ).toBe(true);
    });
  });

  describe('audit', () => {
    it("records each reservation and release in the caller's change", async () => {
      await setPlan({ limits: { 'named-user': 2 } });
      await inTenant((tx) => reserve(tx, user(1)));
      await inTenant((tx) => release(tx, user(1)));
      const [row] = await inTenant((tx) => tx.select().from(allocation));
      if (!row?.releasedAt) {
        throw new Error('missing released allocation');
      }
      const entries = await history('allocation', row.id);
      const fields = entries.items.map((item) => `${item.action}:${item.fieldName}`);
      expect(fields).toEqual(
        expect.arrayContaining([
          'insert:product',
          'insert:kind',
          'insert:subject',
          'insert:allocated_at',
          'update:released_at',
        ]),
      );
      expect(entries.items.find((item) => item.fieldName === 'released_at')?.after).toBe(
        row.releasedAt.toISOString(),
      );
      expect(entries.items.every((item) => item.actorType === 'user')).toBe(true);
    });

    it('refuses to reserve or release outside an audited write, and writes nothing', async () => {
      const plain = <T>(run: (tx: AppDatabase) => Promise<T>) =>
        withScopedTransaction(database.app, authFor(tenantA()), noScope, run);
      expect(await failureOf(plain((tx) => reserve(tx, user(1))))).toBeInstanceOf(
        AuditSessionError,
      );
      expect(await failureOf(plain((tx) => release(tx, user(1))))).toBeInstanceOf(
        AuditSessionError,
      );
      expect(await inTenant((tx) => tx.select().from(entitlement))).toHaveLength(0);
      expect(await inTenant((tx) => tx.select().from(allocation))).toHaveLength(0);
    });

    it('never deletes an allocation', async () => {
      await inTenant((tx) => reserve(tx, user(1)));
      const failure = await failureOf(
        inTenant((tx) => tx.delete(allocation).where(eq(allocation.subject, 'user-1'))),
      );
      expect(postgresCode(failure)).toBe('55000');
      expect(await openCount()).toBe(1);
    });
  });

  describe('operator command', () => {
    const operator = { id: uuidv7(), label: 'platform operations: A. Rao' };

    it('writes a plan, replaces it, and audits both as the operator', async () => {
      const created = await applyEntitlement(database.app, {
        tenantId: tenantA().id,
        operator,
        plan: plan({ features: ['portals', 'core'], limits: { 'named-user': 50, site: 12 } }),
        today,
      });
      // Version 1 is the default row the command creates first; the plan replaces it.
      expect(created.version).toBe(2);
      expect(created.features).toEqual(['core', 'portals']);

      const replaced = await applyEntitlement(database.app, {
        tenantId: tenantA().id,
        operator,
        plan: plan({ planCode: 'growth', limits: { 'named-user': 80 }, state: 'suspended' }),
        today,
      });
      expect(replaced.id).toBe(created.id);
      expect(replaced.version).toBe(3);

      const rows = await inTenant((tx) => tx.select().from(entitlement));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        planCode: 'growth',
        state: 'suspended',
        limits: { 'named-user': 80 },
        updatedBy: operator.id,
        createdBy: operator.id,
      });

      const entries = await history('entitlement', created.id);
      expect(entries.items.length).toBeGreaterThan(0);
      expect(
        entries.items.every(
          (item) => item.actorType === 'operator' && item.actorLabel === operator.label,
        ),
      ).toBe(true);
      expect(
        entries.items.some((item) => item.fieldName === 'plan_code' && item.after === 'growth'),
      ).toBe(true);
    });

    it('enforces the new limits at once', async () => {
      await applyEntitlement(database.app, {
        tenantId: tenantA().id,
        operator,
        plan: plan({ limits: { 'named-user': 1 } }),
        today,
      });
      await inTenant((tx) => reserve(tx, user(1)));
      const failure = await failureOf(inTenant((tx) => reserve(tx, user(2))));
      expect(failure).toMatchObject({ code: 'ENT-001' });
    });

    it('rejects an invalid plan', async () => {
      const failure = await failureOf(
        applyEntitlement(database.app, {
          tenantId: tenantA().id,
          operator,
          plan: plan({ limits: { 'named-user': -1 } }),
          today,
        }),
      );
      expect(failure).toMatchObject({ code: 'WRITE-001' });
      expect(await inTenant((tx) => tx.select().from(entitlement))).toHaveLength(0);
    });

    it('rejects a plan that starts after today', async () => {
      const failure = await failureOf(
        applyEntitlement(database.app, {
          tenantId: tenantA().id,
          operator,
          plan: plan({ validFrom: '2026-06-16' }),
          today,
        }),
      );
      expect(failure).toMatchObject({
        code: 'WRITE-001',
        fields: [expect.objectContaining({ field: 'validFrom' })],
      });
      expect(await inTenant((tx) => tx.select().from(entitlement))).toHaveLength(0);
    });

    it('leaves another tenant on the default plan', async () => {
      await applyEntitlement(database.app, {
        tenantId: tenantA().id,
        operator,
        plan: plan({ limits: { 'named-user': 1 } }),
        today,
      });
      const result = await inTenant((tx) => usage(tx, product, today), tenantB());
      expect(result.isDefault).toBe(true);
    });
  });
});

function stamp(tenant: SeededTenant) {
  return {
    tenantId: tenant.id,
    createdBy: tenant.users.corporate.id,
    updatedBy: tenant.users.corporate.id,
  };
}

defineTenantIsolation({
  name: 'entitlement.entitlement',
  schema: 'entitlement',
  table: 'entitlement',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const [row] = await tx
      .insert(entitlement)
      .values({ ...stamp(tenant), product, planCode: 'starter', validFrom: '2026-01-01' })
      .returning({ id: entitlement.id });
    return row?.id ?? '';
  },
  async readById(tx, id) {
    const rows = await tx.select().from(entitlement).where(eq(entitlement.id, id));
    return rows[0];
  },
  async updateById(tx, id) {
    const rows = await tx
      .update(entitlement)
      .set({ planCode: 'changed' })
      .where(eq(entitlement.id, id))
      .returning({ id: entitlement.id });
    return rows.length;
  },
  async insertForeign(tx, _actor, victim) {
    await tx
      .insert(entitlement)
      .values({ ...stamp(victim), product, planCode: 'starter', validFrom: '2026-01-01' });
  },
} satisfies TenantIsolationSubject);

defineTenantIsolation({
  name: 'entitlement.allocation',
  schema: 'entitlement',
  table: 'allocation',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const [row] = await tx
      .insert(allocation)
      .values({ ...stamp(tenant), product, kind: 'named-user', subject: 'user-1' })
      .returning({ id: allocation.id });
    return row?.id ?? '';
  },
  async readById(tx, id) {
    const rows = await tx.select().from(allocation).where(eq(allocation.id, id));
    return rows[0];
  },
  async updateById(tx, id) {
    const rows = await tx
      .update(allocation)
      .set({ subject: 'changed' })
      .where(eq(allocation.id, id))
      .returning({ id: allocation.id });
    return rows.length;
  },
  async insertForeign(tx, _actor, victim) {
    await tx
      .insert(allocation)
      .values({ ...stamp(victim), product, kind: 'named-user', subject: 'user-1' });
  },
} satisfies TenantIsolationSubject);
