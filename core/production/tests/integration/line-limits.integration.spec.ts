import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { auditEntryProbe } from '@loomtiq/testing';
import { productionOrderDeviation } from '../../infra/floor-schema';
import { productionOrder, productionOrderLine } from '../../infra/order-schema';
import {
  floor,
  kilograms,
  operator,
  OPERATOR_KEYS,
  releaseWithStockAtTheLine,
  storedDispensings,
  storedLines,
} from './floor-command-fixture';
import { insertDispensing } from './floor-fixture';
import { wiredToInventory } from './inventory-fixture';
import { reachTheLock, signal } from './lock-fixture';
import { storedEvents, storedOrders, type Wired } from './order-command-fixture';
import { asPlanner, branchOf } from './order-fixture';
import { author, colleague, otherBranch, refusalOf, requestBy } from './recipe-command-fixture';
import { database, home, otherTenant } from './recipe-fixture';

const APPROVER_KEYS = ['production.dispensing.approve'];

let wired: Wired;
let atTheLine: Awaited<ReturnType<typeof releaseWithStockAtTheLine>>;

/** Somebody who may accept a limit, and may dispense as well. */
const approver = () => requestBy(author(), [...APPROVER_KEYS, ...OPERATOR_KEYS]);

const upperLimit = (value: string) => ({ side: 'upper', quantity: kilograms(value) });
const lowerLimit = (value: string) => ({ side: 'lower', quantity: kilograms(value) });

const deviationTo = (limit: object, change: object = {}) => ({
  commandId: uuidv7(),
  orderLineId: atTheLine.binderLine.id,
  limit,
  reason: 'The lot is weaker than usual',
  ...change,
});

const accept = (limit: object, change: object = {}) =>
  floor(wired.ports).acceptDeviation(approver(), deviationTo(limit, change));

const dispense = (value: string) => floor(wired.ports).dispense(operator(), atTheLine.take(value));

const finishing = (change: object = {}) => ({
  commandId: uuidv7(),
  orderLineId: atTheLine.binderLine.id,
  ...change,
});

const finish = (change: object = {}) =>
  floor(wired.ports).finishLine(operator(), finishing(change));

const storedDeviations = () =>
  asPlanner((tx) =>
    tx
      .select()
      .from(productionOrderDeviation)
      .orderBy(productionOrderDeviation.side, productionOrderDeviation.deviationNumber),
  );

const setLine = (change: Partial<typeof productionOrderLine.$inferInsert>) =>
  asPlanner((tx) =>
    tx
      .update(productionOrderLine)
      .set(change)
      .where(eq(productionOrderLine.id, atTheLine.binderLine.id)),
  );

const auditsOf = (entity: string) =>
  asPlanner((tx) => tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entity, entity)));

beforeEach(async () => {
  await database.reset();
  wired = await wiredToInventory();
  atTheLine = await releaseWithStockAtTheLine(wired);
});

describe('accepting a deviation', () => {
  it('#1507 TC1 lets a dispensing pass that was above the upper limit', async () => {
    expect(await refusalOf(dispense('610'))).toMatchObject({ code: 'order_line_above_limit' });
    const { data: accepted } = await accept(upperLimit('610'));
    expect(accepted).toEqual({
      commandId: expect.any(String),
      orderId: atTheLine.orderId,
      orderLineId: atTheLine.binderLine.id,
    });
    const { data: dispensed } = await dispense('610');
    expect(dispensed.dispensed).toEqual(kilograms('610'));
  });

  it('#1507 TC2 needs its own right', async () => {
    const attempt = floor(wired.ports).acceptDeviation(operator(), deviationTo(upperLimit('610')));
    await expect(attempt).rejects.toThrow('production.dispensing.approve');
    expect(await storedDeviations()).toEqual([]);
  });

  it('#1507 TC2 needs a reason', async () => {
    expect(await refusalOf(accept(upperLimit('610'), { reason: ' ' }))).toMatchObject({
      fields: [{ field: 'reason' }],
    });
    expect(await storedDeviations()).toEqual([]);
  });

  it('#1507 TC3 keeps whoever accepted it from dispensing against the line', async () => {
    await accept(upperLimit('610'));
    const own = floor(wired.ports).dispense(approver(), atTheLine.take('10'));
    expect(await refusalOf(own)).toMatchObject({ code: 'order_deviation_accepted_by_self' });
    expect(await storedDispensings()).toEqual([]);
  });

  it('#1507 TC5 keeps every limit that was accepted, and judges against the newest', async () => {
    await accept(upperLimit('690'));
    const [first] = await storedDeviations();
    await accept({ side: 'upper', quantity: { value: '612500', unit: 'GRM' } });
    expect(await storedDeviations()).toEqual([
      first,
      expect.objectContaining({
        orderId: atTheLine.orderId,
        orderLineId: atTheLine.binderLine.id,
        side: 'upper',
        deviationNumber: 2,
        limitValue: '612.500000',
        limitUnit: 'KGM',
        reason: 'The lot is weaker than usual',
        createdBy: author().id,
        createdByName: author().email,
      }),
    ]);
    expect(await refusalOf(dispense('612.501'))).toMatchObject({ code: 'order_line_above_limit' });
    await dispense('612.5');
  });

  it('#1507 TC5 replaces the limit of its own side only', async () => {
    await accept(upperLimit('650'));
    await accept(lowerLimit('500'));
    expect(await refusalOf(dispense('650.001'))).toMatchObject({ code: 'order_line_above_limit' });
    await dispense('499.999');
    expect(await refusalOf(finish())).toMatchObject({ code: 'order_line_below_limit' });
    await dispense('0.001');
    await finish();
  });

  it.each([
    ['an upper limit below the lower one', { side: 'upper', quantity: kilograms('593.999') }],
    ['a lower limit above the upper one', { side: 'lower', quantity: kilograms('606.001') }],
  ])('#1507 refuses %s', async (_case, limit) => {
    expect(await refusalOf(accept(limit))).toMatchObject({
      code: 'order_line_limits_reversed',
      fields: [{ field: 'limit.quantity', message: expect.stringContaining('above') }],
    });
    expect(await storedDeviations()).toEqual([]);
  });

  it('#1507 judges a new limit against the accepted one of the other side', async () => {
    await accept(lowerLimit('500'));
    await accept(upperLimit('500'));
    expect(await refusalOf(accept(lowerLimit('594')))).toMatchObject({
      code: 'order_line_limits_reversed',
    });
  });

  it.each([
    ['of another kind', { value: '610', unit: 'LTR' }, 'exactly in KGM'],
    ['too large to keep', { value: '99999999999999', unit: 'TNE' }, 'or is too large'],
    ['finer than the item is weighed', kilograms('610.0001'), '3 decimals'],
  ])('#1507 refuses a limit that is %s', async (_case, quantity, message) => {
    expect(await refusalOf(accept({ side: 'upper', quantity }))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'limit.quantity', message: expect.stringContaining(message) }],
    });
  });

  it('#1507 accepts an upper limit below what is dispensed, and then takes nothing more', async () => {
    await dispense('600');
    await accept(upperLimit('595'));
    expect(await refusalOf(dispense('0.001'))).toMatchObject({ code: 'order_line_above_limit' });
    await finish();
  });

  it('#1507 numbers the limits of each side by themselves, also when two are accepted at once', async () => {
    await accept(lowerLimit('500'));
    await Promise.all([accept(upperLimit('650')), accept(upperLimit('660'))]);
    const numbers = (await storedDeviations()).map(({ side, deviationNumber }) => [
      side,
      deviationNumber,
    ]);
    expect(numbers).toEqual([
      ['lower', 1],
      ['upper', 1],
      ['upper', 2],
    ]);
  });

  it('#1507 audits the limit and its reason', async () => {
    await accept(upperLimit('610'));
    const audits = await auditsOf('production_order_deviation');
    expect(audits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fieldName: 'limit_value', afterValue: '610' }),
        expect.objectContaining({
          fieldName: 'reason',
          afterValue: 'The lot is weaker than usual',
        }),
      ]),
    );
  });
});

describe('finishing a line', () => {
  it('#1507 TC4 refuses a line below its lower limit until a lower one is accepted', async () => {
    await dispense('593.999');
    expect(await refusalOf(finish())).toMatchObject({
      code: 'order_line_below_limit',
      fields: [
        {
          field: 'orderLineId',
          message: expect.stringContaining('593.999 KGM against 594.000 KGM'),
        },
      ],
    });
    expect((await storedLines())[0]?.finishedAt).toBeNull();
    await accept(lowerLimit('593'));
    await finish();
    expect((await storedLines())[0]?.finishedAt).toBeInstanceOf(Date);
  });

  it('#1507 TC7 stores who finished the line and when, and leaves the order as it was', async () => {
    await dispense('600');
    const orderBefore = await storedOrders();
    const eventsBefore = await storedEvents();
    const { data: finished } = await finish();
    expect(finished).toMatchObject({
      orderId: atTheLine.orderId,
      orderLineId: atTheLine.binderLine.id,
    });
    expect(await storedLines()).toMatchObject([
      {
        finishedAt: expect.any(Date),
        finishedById: colleague().id,
        finishedByName: colleague().email,
        version: atTheLine.binderLine.version + 1,
      },
      { finishedAt: null, version: atTheLine.fillerLine.version },
    ]);
    expect(await storedOrders()).toEqual(orderBefore);
    expect(await storedEvents()).toEqual(eventsBefore);
    expect(await auditsOf('production_order_line')).toContainEqual(
      expect.objectContaining({
        entityId: atTheLine.binderLine.id,
        fieldName: 'finished_by_name',
        afterValue: colleague().email,
      }),
    );
  });

  it('#1507 TC7 needs the right to dispense', async () => {
    const attempt = floor(wired.ports).finishLine(requestBy(author(), APPROVER_KEYS), finishing());
    await expect(attempt).rejects.toThrow('production.dispensing.save');
  });

  it('#1507 TC7 takes nothing more against a finished line', async () => {
    await dispense('600');
    await finish();
    const attempts = [() => dispense('1'), () => finish(), () => accept(upperLimit('700'))];
    for (const attempt of attempts) {
      expect(await refusalOf(attempt())).toMatchObject({
        code: 'order_line_finished',
        fields: [{ field: 'orderLineId' }],
      });
    }
  });

  it('#1507 TC7 stores one finish when it is sent again', async () => {
    await dispense('600');
    const body = finishing();
    const first = await finish(body);
    expect(await finish(body)).toEqual(first);
    expect((await storedLines())[0]?.version).toBe(atTheLine.binderLine.version + 1);
  });

  it('#1507 counts what was reversed as not dispensed', async () => {
    await dispense('600');
    const [taken] = await storedDispensings();
    const { id: reversesId, stockKeyId } = taken ?? {};
    const reversal = { reversesId, stockKeyId, quantityValue: '600' };
    const orderLine = { orderId: atTheLine.orderId, orderLineId: atTheLine.binderLine.id };
    await asPlanner((tx) => insertDispensing(tx, home(), { ...orderLine, ...reversal }));
    expect(await refusalOf(finish())).toMatchObject({ code: 'order_line_below_limit' });
  });

  describe('by the person who accepted a limit', () => {
    const finishAsApprover = () => floor(wired.ports).finishLine(approver(), finishing());

    it('#1899 TC1, TC2 is refused below the lower limit of the recipe, and left to somebody else', async () => {
      await dispense('500');
      await accept(lowerLimit('500'));

      expect(await refusalOf(finishAsApprover())).toMatchObject({
        code: 'order_deviation_accepted_by_self',
        fields: [
          {
            field: 'orderLineId',
            message: expect.stringContaining('line 1: 500 KGM against 594.000 KGM'),
          },
        ],
      });
      expect((await storedLines())[0]?.finishedAt).toBeNull();

      await finish();
      expect((await storedLines())[0]?.finishedByName).toBe(colleague().email);
    });

    it('#2284 TC1, TC2 is told that somebody else has to dispense, or finish on that limit', async () => {
      await dispense('500');
      await accept(lowerLimit('500'));
      const dispenseAsApprover = () =>
        floor(wired.ports).dispense(approver(), atTheLine.take('10'));
      for (const attempt of [finishAsApprover, dispenseAsApprover]) {
        const { message } = await refusalOf(attempt());
        expect(message).toContain('cannot dispense against it');
        expect(message).toContain('cannot finish it on a lower limit they accepted');
        expect(message).toContain('Somebody else has to do it.');
      }
    });

    it('#1899 TC3 is allowed from the lower limit of the recipe on, which uses no accepted limit', async () => {
      await dispense('594');
      await accept(lowerLimit('500'));
      await accept(upperLimit('610'));
      await finishAsApprover();
      expect((await storedLines())[0]?.finishedByName).toBe(author().email);
    });

    it('#1899 TC4 is allowed once somebody else accepted a newer lower limit', async () => {
      await dispense('495');
      await accept(lowerLimit('495'));
      const second = requestBy(colleague(), APPROVER_KEYS);
      await floor(wired.ports).acceptDeviation(second, deviationTo(lowerLimit('490')));
      expect(await refusalOf(finish())).toMatchObject({ code: 'order_deviation_accepted_by_self' });
      await finishAsApprover();
      expect((await storedLines())[0]?.finishedByName).toBe(author().email);
    });
  });

  it('#1507 refuses a dispensing that waited while the line was finished', async () => {
    await dispense('600');
    const held = signal();
    const mayCommit = signal();
    const holding = asPlanner(async (tx) => {
      await tx.select().from(productionOrder).for('update');
      held.give();
      await mayCommit.given;
    });
    await held.given;
    const finishes = finish();
    await reachTheLock();
    const dispensing = refusalOf(dispense('1'));
    await reachTheLock();
    mayCommit.give();
    await holding;
    await finishes;
    expect(await dispensing).toMatchObject({ code: 'order_line_finished' });
    expect(await storedDispensings()).toHaveLength(1);
  });

  describe('of a line that a lot attribute links', () => {
    beforeEach(() =>
      setLine({ roundedValue: null, linkAttributeKey: 'density', linkRule: 'multiply' }),
    );

    it('#1507 accepts no limit', async () => {
      expect(await refusalOf(accept(upperLimit('610')))).toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'orderLineId', message: expect.stringContaining('no limits') }],
      });
    });

    it('#1507 stores the finish at any total', async () => {
      await finish();
      expect((await storedLines())[0]?.finishedAt).toBeInstanceOf(Date);
    });
  });
});

describe.each([
  ['accepting a deviation', () => accept(upperLimit('610'))],
  ['finishing a line', () => finish()],
])('%s', (_command, attempt) => {
  it.each(['completed', 'closed', 'cancelled'])(
    '#1507 is refused for an order that is %s',
    async (status) => {
      await asPlanner((tx) => tx.update(productionOrder).set({ status }));
      expect(await refusalOf(attempt())).toMatchObject({ code: 'order_step_not_allowed' });
    },
  );
});

describe('a line of somebody else', () => {
  it.each([
    ['another tenant', () => [otherTenant().users.corporate, branchOf(otherTenant())] as const],
    ['another branch', () => [author(), otherBranch()] as const],
  ])('#1507 TC6 is not found by %s', async (_case, caller) => {
    const [user, branchId] = caller();
    const request = requestBy(user, [...APPROVER_KEYS, ...OPERATOR_KEYS], branchId);
    const controller = floor(wired.ports);
    const attempts = [
      () => controller.acceptDeviation(request, deviationTo(upperLimit('610'))),
      () => controller.finishLine(request, finishing()),
    ];
    for (const attempt of attempts) {
      expect(await refusalOf(attempt())).toMatchObject({ code: 'order_line_not_found' });
    }
    expect(await storedDeviations()).toEqual([]);
    expect((await storedLines())[0]?.finishedAt).toBeNull();
  });
});
