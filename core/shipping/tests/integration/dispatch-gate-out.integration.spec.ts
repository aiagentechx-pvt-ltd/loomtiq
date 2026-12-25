import { and, eq } from 'drizzle-orm';
import { dispatchErrors, shelfLifeErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe } from '@loomtiq/testing';
import { deriveCommandId, WriteError, WriteErrorCode } from '@loomtiq/write';
import { ShippingRefusal } from '../../index';
import { dispatch } from '../../infra/schema';
import { createSeries, FakeStock, HOST_BUSINESS_DATE } from './create-dispatch-fixture';
import { branchOf, database, home, insertDispatch } from './dispatch-fixture';
import {
  FakeShipping,
  gateOutWith,
  readyDispatch,
  refusalCodeOf,
} from './dispatch-gate-out-fixture';

/** Not the host's date, so a test sees which of the two is posted. */
const BODY_BUSINESS_DATE = '2026-12-20';
const WAIT_MS = 250;
const START_TIMEOUT_MS = 10_000;

let stock: FakeStock;
let shipping: FakeShipping;

beforeEach(async () => {
  await database.reset();
  await createSeries();
  stock = new FakeStock();
  shipping = new FakeShipping(stock);
});

const bodyOf = (dispatchId: string) => ({
  commandId: uuidv7(),
  businessDate: BODY_BUSINESS_DATE,
  dispatchId,
});

const gateOut = (body: object, options?: Parameters<typeof gateOutWith>[2]) =>
  gateOutWith(shipping, body, options);

async function stored(dispatchId: string) {
  const rows = await asUser(database, home().users.corporate, (tx) =>
    tx.select().from(dispatch).where(eq(dispatch.id, dispatchId)),
  );
  return rows[0];
}

/** The audited after-values of one kind of change, as `field=value`. */
function auditedAfter(entity: 'dispatch' | 'movement', action: 'insert' | 'update') {
  return asUser(database, home().users.corporate, async (tx) => {
    const rows = await tx
      .select({
        field: auditEntryProbe.fieldName,
        after: auditEntryProbe.afterValue,
      })
      .from(auditEntryProbe)
      .where(and(eq(auditEntryProbe.entity, entity), eq(auditEntryProbe.action, action)));
    return rows.map((row) => `${row.field}=${row.after}`).sort();
  });
}

async function expectStillReady(dispatchId: string): Promise<void> {
  expect(await stored(dispatchId)).toMatchObject({
    status: 'ready',
    version: 1,
    shippedAt: null,
    shipMovementId: null,
    shipUnitsMovementId: null,
  });
  expect(await auditedAfter('dispatch', 'update')).toEqual([]);
  expect(await auditedAfter('movement', 'insert')).toEqual([]);
}

/** 100 loose pieces of a key of 120, and a unit that holds two keys. */
async function dispatchOfBothKinds() {
  const looseKey = stock.addKey({ onHand: '120' });
  const unitKeys = [stock.addKey({ onHand: '30' }), stock.addKey({ onHand: '12' })];
  const unitId = stock.addUnit(unitKeys, { code: 'U1' });
  const made = await readyDispatch(stock, [
    { kind: 'stock', stockKeyId: looseKey, quantity: { value: '100', unit: 'H87' } },
    { kind: 'unit', handlingUnitId: unitId },
  ]);
  return { ...made, looseKey, unitKeys, unitId };
}

/** A plain refusal of the owner of stock about the first named unit. */
const unitRefusalOf = (message: string) =>
  new WriteError(WriteErrorCode.invalid, 'The request is not valid.', {
    fields: [{ field: 'lines.0.handlingUnitId', message }],
  });

/** What inventory answers when a named unit was shipped by someone else a moment ago. */
const emptyUnitRefusal = () => unitRefusalOf('An empty unit has no place. (U1)');

/** What inventory answers when stock of a named unit was scrapped or adjusted a moment ago. */
const unexpectedContentsRefusal = () =>
  unitRefusalOf('The handling unit does not hold exactly what this shipment expects. (U1)');

describe('dispatch gate-out', () => {
  it('FGD-T07 TC1 ships loose stock and whole units and marks the dispatch shipped, with one audit row', async () => {
    const { dispatchId, number, looseKey, unitId, unitKeys } = await dispatchOfBothKinds();
    const body = bodyOf(dispatchId);

    const gatedOut = await gateOut(body);

    const sourceDocument = { type: 'dispatch', id: dispatchId, code: number };
    expect(shipping.stockCommands).toEqual([
      {
        commandId: deriveCommandId(body.commandId, 'ship'),
        businessDate: HOST_BUSINESS_DATE,
        sourceDocument,
        lines: [{ stockKeyId: looseKey, quantity: { value: '100.000000', unit: 'H87' } }],
      },
    ]);
    expect(shipping.unitCommands).toEqual([
      {
        commandId: deriveCommandId(body.commandId, 'ship_units'),
        businessDate: HOST_BUSINESS_DATE,
        sourceDocument,
        lines: [
          {
            handlingUnitId: unitId,
            expectedContents: [
              { stockKeyId: unitKeys[0], baseQuantity: { value: '30.000000', unit: 'H87' } },
              { stockKeyId: unitKeys[1], baseQuantity: { value: '12.000000', unit: 'H87' } },
            ],
          },
        ],
      },
    ]);
    const [shipUnitsMovementId, shipMovementId] = shipping.movementIds;
    const row = await stored(dispatchId);
    expect(row).toMatchObject({
      status: 'shipped',
      version: 2,
      shippedById: home().users.corporate.id,
      shippedByName: home().users.corporate.email,
      shipMovementId,
      shipUnitsMovementId,
    });
    expect(gatedOut.data).toEqual({
      commandId: body.commandId,
      dispatchId,
      shipMovementIds: [shipMovementId, shipUnitsMovementId],
      shippedAt: row?.shippedAt?.toISOString(),
    });
    const audited = await auditedAfter('dispatch', 'update');
    expect(audited.filter((entry) => entry.startsWith('status='))).toEqual(['status=shipped']);
    expect(audited).toEqual(
      expect.arrayContaining([
        `ship_movement_id=${shipMovementId}`,
        `ship_units_movement_id=${shipUnitsMovementId}`,
      ]),
    );
  });

  it('#981 TC5 expects in each named unit exactly the dispatch lines of that unit', async () => {
    const looseKey = stock.addKey({ onHand: '5' });
    const firstKey = stock.addKey({ onHand: '0.3', unit: 'KGM' });
    const secondKey = stock.addKey({ onHand: '7' });
    const firstUnit = stock.addUnit([firstKey]);
    const secondUnit = stock.addUnit([secondKey]);
    const { dispatchId } = await readyDispatch(stock, [
      { kind: 'unit', handlingUnitId: firstUnit },
      { kind: 'stock', stockKeyId: looseKey, quantity: { value: '5', unit: 'H87' } },
      { kind: 'unit', handlingUnitId: secondUnit },
    ]);

    await gateOut(bodyOf(dispatchId));

    expect(shipping.unitCommands.map((command) => command.lines)).toEqual([
      [
        {
          handlingUnitId: firstUnit,
          expectedContents: [
            { stockKeyId: firstKey, baseQuantity: { value: '0.300000', unit: 'KGM' } },
          ],
        },
        {
          handlingUnitId: secondUnit,
          expectedContents: [
            { stockKeyId: secondKey, baseQuantity: { value: '7.000000', unit: 'H87' } },
          ],
        },
      ],
    ]);
  });

  it('#981 TC5 stays in when the posting finds other contents under its own lock', async () => {
    const { dispatchId } = await dispatchOfBothKinds();
    shipping.unitRefusal = unexpectedContentsRefusal();

    const code = await refusalCodeOf(gateOut(bodyOf(dispatchId)));

    expect(code).toBe(dispatchErrors.dispatchUnitChanged.code);
    expect(shipping.stockCommands).toHaveLength(0);
    await expectStillReady(dispatchId);
  });

  it('#1233 TC3 locks the units and all their stock with the loose stock, once', async () => {
    const { dispatchId, looseKey, unitKeys, unitId } = await dispatchOfBothKinds();

    await gateOut(bodyOf(dispatchId));

    expect(shipping.lockedStock).toHaveLength(1);
    expect(shipping.lockedStock[0]).toMatchObject({
      branchId: branchOf(home()),
      handlingUnitIds: [unitId],
    });
    expect([...(shipping.lockedStock[0]?.stockKeyIds ?? [])].sort()).toEqual(
      [looseKey, ...unitKeys].sort(),
    );
  });

  it('#1233 TC3 posts nothing and names the unit when it changed before the locks were taken', async () => {
    const { dispatchId } = await dispatchOfBothKinds();
    shipping.lockRefusal = emptyUnitRefusal();

    const code = await refusalCodeOf(gateOut(bodyOf(dispatchId)));

    expect(code).toBe(dispatchErrors.dispatchUnitChanged.code);
    expect(shipping.unitCommands).toHaveLength(0);
    expect(shipping.stockCommands).toHaveLength(0);
    await expectStillReady(dispatchId);
  });

  it('FGD-T07 TC2 posts one movement for a dispatch of whole units only', async () => {
    const unitId = stock.addUnit([stock.addKey({ onHand: '30' })]);
    const { dispatchId } = await readyDispatch(stock, [{ kind: 'unit', handlingUnitId: unitId }]);

    const gatedOut = await gateOut(bodyOf(dispatchId));

    expect(shipping.lockedStock).toHaveLength(0);
    expect(shipping.stockCommands).toHaveLength(0);
    expect(gatedOut.data.shipMovementIds).toEqual(shipping.movementIds);
    expect(shipping.movementIds).toHaveLength(1);
    expect(await stored(dispatchId)).toMatchObject({
      status: 'shipped',
      shipMovementId: null,
      shipUnitsMovementId: shipping.movementIds[0],
    });
  });

  it('FGD-T07 TC2 posts one movement for a dispatch of loose stock only', async () => {
    const quantity = { value: '5', unit: 'H87' };
    const line = { kind: 'stock' as const, stockKeyId: stock.addKey(), quantity };
    const { dispatchId } = await readyDispatch(stock, [line]);

    await gateOut(bodyOf(dispatchId));

    expect(shipping.lockedStock).toHaveLength(0);
    expect(shipping.unitCommands).toHaveLength(0);
    expect(await stored(dispatchId)).toMatchObject({
      status: 'shipped',
      shipMovementId: shipping.movementIds[0],
      shipUnitsMovementId: null,
    });
  });

  it('FGD-T07 TC3 refuses a dispatch that has already gone through the gate', async () => {
    const { dispatchId } = await dispatchOfBothKinds();
    await gateOut(bodyOf(dispatchId));
    const first = await stored(dispatchId);

    const code = await refusalCodeOf(gateOut(bodyOf(dispatchId)));

    expect(code).toBe(dispatchErrors.dispatchAlreadyShipped.code);
    expect(shipping.movementIds).toHaveLength(2);
    expect(await stored(dispatchId)).toEqual(first);
  });

  it('FGD-T07 TC3 finds no dispatch for an unknown id or one of another branch', async () => {
    const otherBranch = home().branches[1];
    if (!otherBranch) {
      throw new Error('the fixture needs a second branch');
    }
    const elsewhere = await asUser(database, home().users.corporate, (tx) =>
      insertDispatch(tx, home(), { branchId: otherBranch.id }),
    );

    expect(await refusalCodeOf(gateOut(bodyOf(uuidv7())))).toBe(
      dispatchErrors.dispatchNotFound.code,
    );
    expect(await refusalCodeOf(gateOut(bodyOf(elsewhere)))).toBe(
      dispatchErrors.dispatchNotFound.code,
    );
    expect((await stored(elsewhere))?.status).toBe('ready');
  });

  describe('FGD-T07 TC4 a unit that is not what the pass lists', () => {
    const held = (stockKeyId: string, onHand: string) => ({
      stockKeyId,
      status: 'available',
      onHand,
      reserved: '0',
    });

    it.each([
      { change: 'holds less of a key', now: ([a, b]: string[]) => [held(a, '29'), held(b, '12')] },
      { change: 'has lost a key', now: ([a]: string[]) => [held(a, '30')] },
      {
        change: 'has gained a key',
        now: ([a, b]: string[]) => [held(a, '30'), held(b, '12'), held(uuidv7(), '1')],
      },
      { change: 'was shipped before', now: () => [] },
    ])('FGD-T07 TC4 stays in when it $change', async ({ now }) => {
      const { dispatchId, unitId, unitKeys } = await dispatchOfBothKinds();
      shipping.changedContents.set(unitId, now(unitKeys));

      const code = await refusalCodeOf(gateOut(bodyOf(dispatchId)));

      expect(code).toBe(dispatchErrors.dispatchUnitChanged.code);
      expect(shipping.stockCommands).toHaveLength(0);
      expect(shipping.unitCommands).toHaveLength(0);
      await expectStillReady(dispatchId);
    });

    it('FGD-T07 TC4 stays in when it is shipped just after the check, and no loose stock is posted', async () => {
      const { dispatchId } = await dispatchOfBothKinds();
      shipping.unitRefusal = emptyUnitRefusal();

      const code = await refusalCodeOf(gateOut(bodyOf(dispatchId)));

      expect(code).toBe(dispatchErrors.dispatchUnitChanged.code);
      expect(shipping.unitCommands).toHaveLength(1);
      expect(shipping.stockCommands).toHaveLength(0);
      await expectStillReady(dispatchId);
    });
  });

  it('FGD-T07 TC5 undoes the unit posting when the loose stock is gone, and the same command can be sent again', async () => {
    const { dispatchId, number } = await dispatchOfBothKinds();
    const body = bodyOf(dispatchId);
    const gone = new ShippingRefusal(dispatchErrors.dispatchStockGone, 'dispatchId', number);
    shipping.unitRefusal = gone;

    await expect(gateOut(body)).rejects.toBe(gone);
    await expectStillReady(dispatchId);
    shipping.unitRefusal = null;
    shipping.stockRefusal = gone;
    await expect(gateOut(body)).rejects.toBe(gone);
    // The units were posted before the loose stock was refused, and nothing of that is kept.
    expect(shipping.movementIds).toHaveLength(1);
    await expectStillReady(dispatchId);
    shipping.stockRefusal = null;
    await gateOut(body);

    expect((await stored(dispatchId))?.status).toBe('shipped');
    const stockIds = new Set(shipping.stockCommands.map((command) => command.commandId));
    const unitIds = new Set(shipping.unitCommands.map((command) => command.commandId));
    expect(shipping.unitCommands).toHaveLength(3);
    expect(shipping.stockCommands).toHaveLength(2);
    expect([...stockIds]).toEqual([deriveCommandId(body.commandId, 'ship')]);
    expect([...unitIds]).toEqual([deriveCommandId(body.commandId, 'ship_units')]);
  });

  it('FGD-T07 TC6 lets one of two gate-outs at once post, and the other waits and is refused', async () => {
    const { dispatchId } = await dispatchOfBothKinds();
    let release = () => {};
    shipping.hold = new Promise((resolve) => {
      release = resolve;
    });

    const first = gateOut(bodyOf(dispatchId));
    let second: Promise<string> | undefined;
    let isSecondDone = false;
    try {
      await vi.waitFor(() => expect(shipping.unitCommands).toHaveLength(1), {
        timeout: START_TIMEOUT_MS,
      });
      second = refusalCodeOf(gateOut(bodyOf(dispatchId))).finally(() => {
        isSecondDone = true;
      });
      await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
      expect(isSecondDone).toBe(false);
      // The second waits at the lock, before it has asked what the units hold.
      expect(shipping.describeCalls).toBe(1);
      expect(shipping.unitCommands).toHaveLength(1);
    } finally {
      release();
    }
    await first;

    expect(await second).toBe(dispatchErrors.dispatchAlreadyShipped.code);
    expect(shipping.stockCommands).toHaveLength(1);
    expect(shipping.unitCommands).toHaveLength(1);
    expect(shipping.movementIds).toHaveLength(2);
  });

  it('FGD-T07 TC7 returns the stored result for the same command and refuses another payload', async () => {
    const { dispatchId } = await dispatchOfBothKinds();
    const body = bodyOf(dispatchId);

    const first = await gateOut(body);
    const again = await gateOut(body);

    expect(again.data).toEqual(first.data);
    expect(shipping.movementIds).toHaveLength(2);
    await expect(gateOut({ ...body, dispatchId: uuidv7() })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('FGD-T07 TC7 refuses a caller without the gate-out key and a branch outside the scope', async () => {
    const { dispatchId } = await dispatchOfBothKinds();
    const refused = { code: 'AUTH-005' };

    await expect(
      gateOut(bodyOf(dispatchId), { granted: ['shipping.dispatch.save'] }),
    ).rejects.toMatchObject(refused);
    await expect(gateOut(bodyOf(dispatchId), { branchId: uuidv7() })).rejects.toMatchObject(
      refused,
    );
    await expectStillReady(dispatchId);
  });

  it('#1556 TC4 refuses a dispatch whose lot became short of life while it waited, ships nothing and leaves it ready', async () => {
    stock.tenantMinimumLife = { amount: 6, unit: 'month' };
    const stockKeyId = stock.addKey({ lotCode: 'L-1', expiryDate: '2027-08-22' });
    const unitId = stock.addUnit([stockKeyId], { code: 'U1' });
    const { dispatchId, number } = await readyDispatch(stock, [
      { kind: 'unit', handlingUnitId: unitId },
    ]);

    const attempt = gateOut(bodyOf(dispatchId), { businessDate: '2027-03-22' });

    await expect(attempt).rejects.toMatchObject({
      fields: [
        {
          field: 'dispatchId',
          message: `${shelfLifeErrors.dispatchLifeTooShort.message} (${number}: unit U1, lot L-1, 2027-08-22)`,
        },
      ],
    });
    expect(shipping.unitCommands).toEqual([]);
    await expectStillReady(dispatchId);
  });

  it('#1556 TC4 refuses a dispatch whose loose lot expired while it waited', async () => {
    const stockKeyId = stock.addKey({ lotCode: 'L-1', expiryDate: '2026-12-24' });
    const { dispatchId } = await readyDispatch(stock, [
      { kind: 'stock', stockKeyId, quantity: { value: '100', unit: 'H87' } },
    ]);

    const late = gateOut(bodyOf(dispatchId), { businessDate: '2026-12-25' });

    expect(await refusalCodeOf(late)).toBe(shelfLifeErrors.stockExpired.code);
    await expectStillReady(dispatchId);
  });

  it('#1556 TC4 lets a loose lot out on its last day of use', async () => {
    const stockKeyId = stock.addKey({ lotCode: 'L-1', expiryDate: '2026-12-24' });
    const { dispatchId } = await readyDispatch(stock, [
      { kind: 'stock', stockKeyId, quantity: { value: '100', unit: 'H87' } },
    ]);

    await gateOut(bodyOf(dispatchId), { businessDate: '2026-12-24' });

    expect(await stored(dispatchId)).toMatchObject({ status: 'shipped' });
  });
});
