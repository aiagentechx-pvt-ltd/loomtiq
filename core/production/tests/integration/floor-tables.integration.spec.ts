import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { defineAppendOnlyTenantIsolation, expectPostgres } from '@loomtiq/testing';
import { productionOrderDeviation, productionOrderDispensing } from '../../infra/floor-schema';
import {
  insertDeviation,
  insertDispensing,
  insertLineOfNewOrder,
  type NewDeviation,
  type NewDispensing,
} from './floor-fixture';
import { asPlanner } from './order-fixture';
import { database, home } from './recipe-fixture';

const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';
const PERMISSION_DENIED = '42501';

const lineThatDoesNotExist = () => ({ orderId: uuidv7(), orderLineId: uuidv7() });

// #1492 TC2: two-tenant isolation
defineAppendOnlyTenantIsolation({
  name: 'production.production_order_dispensing',
  schema: 'production',
  table: 'production_order_dispensing',
  ownership: 'branch',
  insertOwn: async (tx, tenant) =>
    insertDispensing(tx, tenant, await insertLineOfNewOrder(tx, tenant)),
  readById: async (tx, id) =>
    (
      await tx.select().from(productionOrderDispensing).where(eq(productionOrderDispensing.id, id))
    )[0] ?? null,
  attemptUpdateById: (tx, id) =>
    tx
      .update(productionOrderDispensing)
      .set({ quantityValue: '1' })
      .where(eq(productionOrderDispensing.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertDispensing(tx, victim, lineThatDoesNotExist());
  },
});

defineAppendOnlyTenantIsolation({
  name: 'production.production_order_deviation',
  schema: 'production',
  table: 'production_order_deviation',
  ownership: 'branch',
  insertOwn: async (tx, tenant) =>
    insertDeviation(tx, tenant, await insertLineOfNewOrder(tx, tenant)),
  readById: async (tx, id) =>
    (
      await tx.select().from(productionOrderDeviation).where(eq(productionOrderDeviation.id, id))
    )[0] ?? null,
  attemptUpdateById: (tx, id) =>
    tx
      .update(productionOrderDeviation)
      .set({ limitValue: '1' })
      .where(eq(productionOrderDeviation.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertDeviation(tx, victim, lineThatDoesNotExist());
  },
});

describe('production order dispensing', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const newLine = () => asPlanner((tx) => insertLineOfNewOrder(tx, home()));
  const dispense = (dispensing: NewDispensing) =>
    asPlanner((tx) => insertDispensing(tx, home(), dispensing));

  it('#1492 TC3 keeps the line, the lot, the quantity, the movement and who dispensed', async () => {
    const dispensing = {
      ...(await newLine()),
      stockKeyId: uuidv7(),
      lotId: uuidv7(),
      movementId: uuidv7(),
    };
    const id = await dispense({ ...dispensing, quantityValue: '36.5' });
    const [stored] = await asPlanner((tx) =>
      tx.select().from(productionOrderDispensing).where(eq(productionOrderDispensing.id, id)),
    );
    expect(stored).toMatchObject({
      ...dispensing,
      quantityValue: '36.500000',
      quantityUnit: 'KGM',
      createdBy: home().users.corporate.id,
      createdByName: 'Operator A',
    });
  });

  it('#1492 TC5 refuses to delete a dispensing', async () => {
    const id = await dispense(await newLine());
    await expectPostgres(PERMISSION_DENIED, () =>
      asPlanner((tx) =>
        tx.delete(productionOrderDispensing).where(eq(productionOrderDispensing.id, id)),
      ),
    );
  });

  it('#1492 TC5 refuses to change a dispensing', async () => {
    const id = await dispense(await newLine());
    await expectPostgres(PERMISSION_DENIED, () =>
      asPlanner((tx) =>
        tx
          .update(productionOrderDispensing)
          .set({ quantityValue: '1' })
          .where(eq(productionOrderDispensing.id, id)),
      ),
    );
  });

  /** A dispensing of 10 KGM, and the reversal that undoes it. */
  const dispenseToReverse = async () => {
    const dispensing = { ...(await newLine()), stockKeyId: uuidv7() };
    const reversesId = await dispense(dispensing);
    return { ...dispensing, reversesId };
  };

  it('#1492 TC6 takes one reversal of a dispensing and refuses a second', async () => {
    const reversal = await dispenseToReverse();
    await dispense(reversal);
    await expectPostgres(UNIQUE_VIOLATION, () => dispense(reversal));
  });

  it('#1492 TC6 refuses a reversal of a reversal', async () => {
    const reversal = await dispenseToReverse();
    const reversesId = await dispense(reversal);
    await expectPostgres(FOREIGN_KEY_VIOLATION, () => dispense({ ...reversal, reversesId }));
  });

  it.each<[string, Partial<NewDispensing>]>([
    ['another stock', { stockKeyId: uuidv7() }],
    ['a part of the quantity', { quantityValue: '9' }],
    ['another unit', { quantityUnit: 'GRM' }],
  ])('#1492 TC6 refuses a reversal of %s', async (_name, change) => {
    const reversal = await dispenseToReverse();
    await expectPostgres(FOREIGN_KEY_VIOLATION, () => dispense({ ...reversal, ...change }));
  });

  it('#1492 TC6 refuses a reversal on another line than the dispensing', async () => {
    const reversal = await dispenseToReverse();
    const otherLine = await newLine();
    await expectPostgres(FOREIGN_KEY_VIOLATION, () => dispense({ ...reversal, ...otherLine }));
  });

  it('#1492 TC7 refuses a line of another order', async () => {
    const { orderId } = await newLine();
    const { orderLineId } = await newLine();
    await expectPostgres(FOREIGN_KEY_VIOLATION, () => dispense({ orderId, orderLineId }));
  });

  it('#1492 refuses a quantity of zero', async () => {
    const line = await newLine();
    await expectPostgres(CHECK_VIOLATION, () => dispense({ ...line, quantityValue: '0' }));
  });
});

describe('production order deviations', () => {
  beforeEach(async () => {
    await database.reset();
  });

  type DeviationOfLine = Omit<NewDeviation, 'orderId' | 'orderLineId'>;
  const accept = (deviation: DeviationOfLine) =>
    asPlanner(async (tx) =>
      insertDeviation(tx, home(), { ...deviation, ...(await insertLineOfNewOrder(tx, home())) }),
    );

  it.each([
    ['lower', '0', '0.000000'],
    ['upper', '38.2', '38.200000'],
  ])(
    '#1492 TC4 keeps a new %s limit of a line with its reason, who and when',
    async (side, limitValue, storedLimit) => {
      const line = await asPlanner((tx) => insertLineOfNewOrder(tx, home()));
      const id = await asPlanner((tx) =>
        insertDeviation(tx, home(), { ...line, side, limitValue }),
      );
      const [stored] = await asPlanner((tx) =>
        tx.select().from(productionOrderDeviation).where(eq(productionOrderDeviation.id, id)),
      );
      expect(stored).toMatchObject({
        ...line,
        side,
        limitValue: storedLimit,
        limitUnit: 'KGM',
        reason: 'The lot is weaker than usual',
        createdBy: home().users.corporate.id,
        createdByName: 'Approver A',
      });
      expect(stored?.createdAt).toBeInstanceOf(Date);
    },
  );

  it('#1492 TC5 refuses to delete a deviation', async () => {
    const id = await accept({});
    await expectPostgres(PERMISSION_DENIED, () =>
      asPlanner((tx) =>
        tx.delete(productionOrderDeviation).where(eq(productionOrderDeviation.id, id)),
      ),
    );
  });

  it('#1492 TC5 refuses to change a deviation', async () => {
    const id = await accept({});
    await expectPostgres(PERMISSION_DENIED, () =>
      asPlanner((tx) =>
        tx
          .update(productionOrderDeviation)
          .set({ limitValue: '39' })
          .where(eq(productionOrderDeviation.id, id)),
      ),
    );
  });

  it('#1492 TC4 numbers the limits of each side of a line, and refuses a number twice', async () => {
    const line = await asPlanner((tx) => insertLineOfNewOrder(tx, home()));
    const acceptAs = (deviation: DeviationOfLine) =>
      asPlanner((tx) => insertDeviation(tx, home(), { ...line, ...deviation }));
    await acceptAs({ side: 'upper', deviationNumber: 1 });
    await acceptAs({ side: 'upper', deviationNumber: 2 });
    await acceptAs({ side: 'lower', deviationNumber: 1 });
    await expectPostgres(UNIQUE_VIOLATION, () => acceptAs({ side: 'upper', deviationNumber: 2 }));
  });

  it.each<[string, DeviationOfLine]>([
    ['a number below one', { deviationNumber: 0 }],
    ['another side', { side: 'middle' }],
    ['an upper limit of zero', { side: 'upper', limitValue: '0' }],
    ['a lower limit below zero', { side: 'lower', limitValue: '-1' }],
    ['an empty reason', { reason: '' }],
  ])('#1492 TC4 refuses %s', async (_name, deviation) => {
    await expectPostgres(CHECK_VIOLATION, () => accept(deviation));
  });
});
