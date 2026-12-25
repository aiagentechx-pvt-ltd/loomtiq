import { eq, sql } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import {
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectPostgres,
} from '@loomtiq/testing';
import { finalFiguresSchema } from '../../domain/final-figures';
import { productionOrderOutput, productionOrderStatusEvent } from '../../infra/order-schema';
import {
  asPlanner,
  insertOrder,
  insertOrderOutput,
  insertStatusEvent,
  type NewOrderOutput,
  type NewStatusEvent,
} from './order-fixture';
import { database, home, insertVersion, type NewVersion } from './recipe-fixture';

const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';
const PERMISSION_DENIED = '42501';

// #1491 TC2: two-tenant isolation
defineTenantIsolation({
  name: 'production.production_order_output',
  schema: 'production',
  table: 'production_order_output',
  ownership: 'branch',
  insertOwn: async (tx, tenant) =>
    insertOrderOutput(tx, tenant, { orderId: await insertOrder(tx, tenant) }),
  readById: async (tx, id) =>
    (await tx.select().from(productionOrderOutput).where(eq(productionOrderOutput.id, id)))[0] ??
    null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(productionOrderOutput)
        .set({ expectedValue: '900' })
        .where(eq(productionOrderOutput.id, id))
        .returning({ id: productionOrderOutput.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertOrderOutput(tx, victim, { orderId: uuidv7() });
  },
});

defineAppendOnlyTenantIsolation({
  name: 'production.production_order_status_event',
  schema: 'production',
  table: 'production_order_status_event',
  ownership: 'branch',
  insertOwn: async (tx, tenant) =>
    insertStatusEvent(tx, tenant, { orderId: await insertOrder(tx, tenant) }),
  readById: async (tx, id) =>
    (
      await tx
        .select()
        .from(productionOrderStatusEvent)
        .where(eq(productionOrderStatusEvent.id, id))
    )[0] ?? null,
  attemptUpdateById: (tx, id) =>
    tx
      .update(productionOrderStatusEvent)
      .set({ createdByName: 'Changed' })
      .where(eq(productionOrderStatusEvent.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertStatusEvent(tx, victim, { orderId: uuidv7() });
  },
});

describe('production order outputs', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const insertOnNewOrder = (output: Omit<NewOrderOutput, 'orderId'>) =>
    asPlanner(async (tx) =>
      insertOrderOutput(tx, home(), { ...output, orderId: await insertOrder(tx, home()) }),
    );

  it.each(['main', 'co_product', 'by_product'])(
    '#1491 TC3 keeps the expected quantity of a %s output, with a variant',
    async (role) => {
      const variantId = uuidv7();
      const outputId = await insertOnNewOrder({ role, variantId, expectedValue: '12.5' });
      const [stored] = await asPlanner((tx) =>
        tx.select().from(productionOrderOutput).where(eq(productionOrderOutput.id, outputId)),
      );
      expect(stored).toMatchObject({
        role,
        variantId,
        expectedValue: '12.500000',
        expectedUnit: 'KGM',
      });
    },
  );

  const packed = { role: 'packed', expectedValue: '800', expectedUnit: 'H87' };
  const byQuantity: NewVersion = { basis: 'by_quantity', batchQuantity: '1' };

  it('#1491 TC6 keeps the count of a packed output and the recipe version it copied', async () => {
    const [stored] = await asPlanner(async (tx) => {
      const packedRecipeVersionId = await insertVersion(tx, home(), byQuantity);
      const orderId = await insertOrder(tx, home());
      await insertOrderOutput(tx, home(), { orderId, ...packed, packedRecipeVersionId });
      return tx
        .select()
        .from(productionOrderOutput)
        .where(eq(productionOrderOutput.packedRecipeVersionId, packedRecipeVersionId));
    });
    expect(stored).toMatchObject({ role: 'packed', expectedValue: '800.000000' });
  });

  it.each<[string, Omit<NewOrderOutput, 'orderId'>]>([
    ['another role', { role: 'waste' }],
    ['packed pieces that are not whole', { ...packed, expectedValue: '800.5' }],
    ['no packed pieces', { ...packed, expectedValue: '0' }],
    ['an expected quantity below zero', { expectedValue: '-1' }],
  ])('#1491 TC3 refuses %s', async (_name, output) => {
    await expectPostgres(CHECK_VIOLATION, () => insertOnNewOrder(output));
  });

  it('#1491 TC6 refuses a packed recipe on an output that is not packed', async () => {
    const packedRecipeVersionId = await asPlanner((tx) => insertVersion(tx, home(), byQuantity));
    await expectPostgres(CHECK_VIOLATION, () => insertOnNewOrder({ packedRecipeVersionId }));
  });

  it('#1491 TC6 refuses a packed recipe by percentage', async () => {
    const packedRecipeVersionId = await asPlanner((tx) => insertVersion(tx, home()));
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      insertOnNewOrder({ ...packed, packedRecipeVersionId }),
    );
  });

  it('#1491 TC3 refuses a second main output', async () => {
    const orderId = await asPlanner(async (tx) => {
      const id = await insertOrder(tx, home());
      await insertOrderOutput(tx, home(), { orderId: id, role: 'main' });
      return id;
    });
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asPlanner((tx) => insertOrderOutput(tx, home(), { orderId, outputNumber: 2, role: 'main' })),
    );
  });

  it('#1491 TC3 refuses an item that is an output of the order already', async () => {
    const itemId = uuidv7();
    const orderId = await asPlanner(async (tx) => {
      const id = await insertOrder(tx, home());
      await insertOrderOutput(tx, home(), { orderId: id, role: 'main', itemId });
      return id;
    });
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asPlanner((tx) =>
        insertOrderOutput(tx, home(), { orderId, outputNumber: 2, role: 'co_product', itemId }),
      ),
    );
  });
});

describe('production order status events', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const insertOnNewOrder = (event: Omit<NewStatusEvent, 'orderId'>) =>
    asPlanner(async (tx) =>
      insertStatusEvent(tx, home(), { ...event, orderId: await insertOrder(tx, home()) }),
    );
  /** The order of the event. */
  const insertOnOneOrder = (event: Omit<NewStatusEvent, 'orderId'>) =>
    asPlanner(async (tx) => {
      const orderId = await insertOrder(tx, home());
      await insertStatusEvent(tx, home(), { ...event, orderId });
      return orderId;
    });
  const readEvent = async (id: string) => {
    const [event] = await asPlanner((tx) =>
      tx.select().from(productionOrderStatusEvent).where(eq(productionOrderStatusEvent.id, id)),
    );
    return event;
  };

  const kilograms = (value: string) => ({ value, unit: 'KGM' });
  const finalFigures = finalFiguresSchema.parse({
    outputs: [
      {
        outputNumber: 1,
        expected: kilograms('1000'),
        reported: kilograms('996'),
        yield: { value: '99.6', unit: 'P1' },
      },
    ],
    packingUse: [
      {
        kind: 'compared',
        bulkLot: { id: uuidv7(), code: 'LOT-1' },
        expected: kilograms('990'),
        consumed: kilograms('996'),
        loss: kilograms('6'),
      },
    ],
  });
  const close = {
    fromStatus: 'completed',
    toStatus: 'closed',
    reason: 'closed',
    finalFigures,
  };
  const reversal = {
    fromStatus: 'in_progress',
    toStatus: 'in_progress',
    reason: 'posting_reversed',
    reasonCode: 'entered_twice',
    movementId: uuidv7(),
  };

  it('#1491 TC4 keeps from and to status, who, when and why', async () => {
    const event = await readEvent(await insertOnNewOrder(reversal));
    expect(event).toMatchObject({
      ...reversal,
      createdBy: home().users.corporate.id,
      createdByName: 'Planner A',
    });
    expect(event?.createdAt).toBeInstanceOf(Date);
  });

  it('#1491 TC5 keeps the yield of each output and the loss with the close', async () => {
    const event = await readEvent(await insertOnNewOrder(close));
    expect(finalFiguresSchema.parse(event?.finalFigures)).toEqual(finalFigures);
  });

  it('#1491 TC5 refuses an update of the stored figures', async () => {
    const id = await insertOnNewOrder(close);
    const changed = { finalFigures: { ...finalFigures, packingUse: [] } };
    await expectPostgres(PERMISSION_DENIED, () =>
      asPlanner((tx) =>
        tx
          .update(productionOrderStatusEvent)
          .set(changed)
          .where(eq(productionOrderStatusEvent.id, id)),
      ),
    );
  });

  it('#1491 TC4 refuses a delete', async () => {
    const id = await insertOnNewOrder(reversal);
    await expectPostgres(PERMISSION_DENIED, () =>
      asPlanner((tx) =>
        tx.delete(productionOrderStatusEvent).where(eq(productionOrderStatusEvent.id, id)),
      ),
    );
  });

  it.each<[string, Omit<NewStatusEvent, 'orderId'>]>([
    ['draft', {}],
    ['released', { fromStatus: 'draft', toStatus: 'released', reason: 'released' }],
    ['completed', { fromStatus: 'in_progress', toStatus: 'completed', reason: 'completed' }],
    ['closed', close],
    [
      'cancelled',
      {
        fromStatus: 'released',
        toStatus: 'cancelled',
        reason: 'cancelled',
        reasonCode: 'no_longer_needed',
      },
    ],
  ])('#1491 TC4 refuses a second time that an order becomes %s', async (_status, event) => {
    const orderId = await insertOnOneOrder(event);
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asPlanner((tx) => insertStatusEvent(tx, home(), { ...event, orderId })),
    );
  });

  it('#1491 TC4 starts an order once, whatever starts it', async () => {
    const started = { fromStatus: 'released', toStatus: 'in_progress', movementId: uuidv7() };
    const orderId = await insertOnOneOrder({ ...started, reason: 'first_issue' });
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asPlanner((tx) =>
        insertStatusEvent(tx, home(), { ...started, reason: 'first_output', orderId }),
      ),
    );
  });

  it('#1491 TC4 keeps every reversal of an order', async () => {
    const orderId = await insertOnOneOrder(reversal);
    await asPlanner((tx) => insertStatusEvent(tx, home(), { ...reversal, orderId }));
  });

  it.each<[string, Omit<NewStatusEvent, 'orderId'>]>([
    ['another status', { toStatus: 'paused' }],
    ['a first event that comes from a status', { fromStatus: 'draft' }],
    ['a reason that leads to another status', { toStatus: 'released' }],
    ['a reversal that changes the status', { ...reversal, toStatus: 'completed' }],
    ['a reversal without a reason', { ...reversal, reasonCode: null }],
    ['a reason in words', { ...reversal, reasonCode: 'Weighed twice' }],
    ['a reversal without its movement', { ...reversal, movementId: null }],
  ])('#1491 TC4 refuses %s', async (_name, event) => {
    await expectPostgres(CHECK_VIOLATION, () => insertOnNewOrder(event));
  });

  it.each<[string, Omit<NewStatusEvent, 'orderId'>]>([
    ['a close without its figures', { ...close, finalFigures: null }],
    ['a close with a JSON null for figures', { ...close, finalFigures: sql`'null'::jsonb` }],
    ['a close with a list for figures', { ...close, finalFigures: sql`'[]'::jsonb` }],
    [
      'figures at completion',
      { fromStatus: 'in_progress', toStatus: 'completed', reason: 'completed', finalFigures },
    ],
  ])('#1491 TC5 refuses %s', async (_name, event) => {
    await expectPostgres(CHECK_VIOLATION, () => insertOnNewOrder(event));
  });
});
