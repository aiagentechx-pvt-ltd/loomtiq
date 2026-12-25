import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, defineTenantIsolation, expectPostgres } from '@loomtiq/testing';
import { productionOrder, productionOrderLine } from '../../infra/order-schema';
import {
  asPlanner,
  branchOf,
  insertOrder,
  insertOrderLine,
  insertOrderOutput,
  type NewOrder,
  type NewOrderLine,
} from './order-fixture';
import { database, home, otherTenant } from './recipe-fixture';

const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

// #1490 TC2: two-tenant isolation
defineTenantIsolation({
  name: 'production.production_order',
  schema: 'production',
  table: 'production_order',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertOrder(tx, tenant),
  readById: async (tx, id) =>
    (await tx.select().from(productionOrder).where(eq(productionOrder.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(productionOrder)
        .set({ neededBy: '2026-12-31' })
        .where(eq(productionOrder.id, id))
        .returning({ id: productionOrder.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertOrder(tx, victim, { recipeVersionId: uuidv7() });
  },
});

defineTenantIsolation({
  name: 'production.production_order_line',
  schema: 'production',
  table: 'production_order_line',
  ownership: 'branch',
  insertOwn: async (tx, tenant) =>
    insertOrderLine(tx, tenant, { orderId: await insertOrder(tx, tenant) }),
  readById: async (tx, id) =>
    (await tx.select().from(productionOrderLine).where(eq(productionOrderLine.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(productionOrderLine)
        .set({ stage: 'Changed' })
        .where(eq(productionOrderLine.id, id))
        .returning({ id: productionOrderLine.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertOrderLine(tx, victim, { orderId: uuidv7() });
  },
});

describe('production order tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1490 TC3 keeps drafts without a number, and a number once per tenant', async () => {
    const numbered = { status: 'released', number: 'ORD-1' };
    await asPlanner(async (tx) => {
      await insertOrder(tx, home());
      await insertOrder(tx, home());
      await insertOrder(tx, home(), numbered);
    });
    const other = otherTenant();
    await asUser(database, other.users.corporate, (tx) => insertOrder(tx, other, numbered));
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asPlanner((tx) => insertOrder(tx, home(), numbered)),
    );
  });

  it.each(['released', 'in_progress', 'completed', 'closed', 'cancelled'])(
    '#1490 TC4 takes the status %s on a numbered order',
    async (status) => {
      await asPlanner((tx) => insertOrder(tx, home(), { status, number: 'ORD-1' }));
    },
  );

  it('#1490 TC4 takes a cancelled order that was never released', async () => {
    await asPlanner((tx) => insertOrder(tx, home(), { status: 'cancelled' }));
  });

  it.each<[string, NewOrder]>([
    ['another status', { status: 'paused', number: 'ORD-1' }],
    ['a draft with a number', { number: 'ORD-1' }],
    ['a released order without a number', { status: 'released' }],
    ['a quantity of zero', { quantityValue: '0' }],
  ])('#1490 TC4 refuses %s', async (_name, order) => {
    await expectPostgres(CHECK_VIOLATION, () => asPlanner((tx) => insertOrder(tx, home(), order)));
  });

  it('#1490 TC4 refuses an order from a recipe version that does not exist', async () => {
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      asPlanner((tx) => insertOrder(tx, home(), { recipeVersionId: uuidv7() })),
    );
  });

  it('#1490 TC5 reads the figures of a line back exactly, and its finish', async () => {
    const finish = {
      finishedAt: new Date('2026-12-26T08:00:00Z'),
      finishedById: uuidv7(),
      finishedByName: 'Operator A',
    };
    const stored = await asPlanner(async (tx) => {
      const lineId = await insertOrderLine(tx, home(), {
        orderId: await insertOrder(tx, home()),
        exactValue: '333.12345678901234',
        roundedValue: '333.124',
        residueValue: '-0.00000000000001',
        residueUnit: 'KGM',
      });
      const readLine = () =>
        tx.select().from(productionOrderLine).where(eq(productionOrderLine.id, lineId));
      const [open] = await readLine();
      await tx.update(productionOrderLine).set(finish).where(eq(productionOrderLine.id, lineId));
      const [finished] = await readLine();
      return { open, finished };
    });

    const figures = {
      exactValue: '333.12345678901234',
      roundedValue: '333.124000',
      residueValue: '-0.00000000000001',
      underPercent: '1.000000',
    };
    expect(stored.open).toMatchObject({ ...figures, finishedAt: null });
    expect(stored.finished).toMatchObject({ ...figures, ...finish });
  });

  const link = { linkAttributeKey: 'density', linkRule: 'multiply' };

  it('#1490 TC5 takes an extra line, and a linked line without a base quantity', async () => {
    await asPlanner(async (tx) => {
      const orderId = await insertOrder(tx, home());
      const extra = { isExtra: true, extraReasonCode: 'reason_a' };
      await insertOrderLine(tx, home(), { orderId, ...extra });
      const linked = { ...link, exactUnit: 'LTR', roundedValue: null };
      await insertOrderLine(tx, home(), { orderId, lineNumber: 2, ...linked });
    });
  });

  it.each<[string, Omit<NewOrderLine, 'orderId'>]>([
    ['an extra line without a reason', { isExtra: true }],
    ['a reason on a line of the recipe', { extraReasonCode: 'reason_a' }],
    ['a link attribute without a rule', { linkAttributeKey: 'density', roundedValue: null }],
    ['a linked line with a base quantity', link],
    ['a line without a base quantity or a link', { roundedValue: null }],
    ['a residue without its unit', { residueValue: '0.1' }],
    ['a finish without who finished it', { finishedAt: new Date('2026-12-26T08:00:00Z') }],
    ['an exact figure of zero', { exactValue: '0' }],
  ])('#1490 TC5 refuses %s', async (_name, line) => {
    await expectPostgres(CHECK_VIOLATION, () =>
      asPlanner(async (tx) => {
        await insertOrderLine(tx, home(), { ...line, orderId: await insertOrder(tx, home()) });
      }),
    );
  });

  it('#1491 refuses a line of a packed output that the order does not have', async () => {
    const orderId = await asPlanner(async (tx) => {
      const id = await insertOrder(tx, home());
      const packed = { role: 'packed', expectedValue: '800', expectedUnit: 'H87' };
      await insertOrderOutput(tx, home(), { orderId: id, outputNumber: 1, ...packed });
      await insertOrderLine(tx, home(), { orderId: id, packedOutputNumber: 1 });
      return id;
    });
    const line = { orderId, lineNumber: 2, packedOutputNumber: 2 };
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      asPlanner((tx) => insertOrderLine(tx, home(), line)),
    );
  });

  it('#1491 TC6 refuses a line of an output that is not packed', async () => {
    const orderId = await asPlanner(async (tx) => {
      const id = await insertOrder(tx, home());
      await insertOrderOutput(tx, home(), { orderId: id, outputNumber: 1, role: 'main' });
      return id;
    });
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      asPlanner((tx) => insertOrderLine(tx, home(), { orderId, packedOutputNumber: 1 })),
    );
  });

  it('#1490 refuses a second line with a residue on an order', async () => {
    const residue = { residueValue: '0.001', residueUnit: 'KGM' };
    const orderId = await asPlanner(async (tx) => {
      const id = await insertOrder(tx, home());
      await insertOrderLine(tx, home(), { orderId: id, ...residue });
      return id;
    });
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asPlanner((tx) => insertOrderLine(tx, home(), { orderId, lineNumber: 2, ...residue })),
    );
  });

  it('#1490 TC6 refuses a line of an order of another tenant', async () => {
    const orderId = await asPlanner((tx) => insertOrder(tx, home()));
    const other = otherTenant();
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      asUser(database, other.users.corporate, (tx) => insertOrderLine(tx, other, { orderId })),
    );
  });

  it('#1490 refuses a line of an order of another branch', async () => {
    const orderId = await asPlanner((tx) => insertOrder(tx, home()));
    const otherBranch = home().branches.find((branch) => branch.id !== branchOf(home()));
    if (!otherBranch) {
      throw new Error('the fixture needs a tenant with two branches');
    }
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      asPlanner((tx) => insertOrderLine(tx, home(), { orderId, branchId: otherBranch.id })),
    );
  });
});
