import { and, eq } from 'drizzle-orm';
import {
  dispatchErrors,
  documentNumberErrors,
  entryDecimalsErrors,
  shelfLifeErrors,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, auditEntryProbe, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { createDispatchCommand, ShippingRefusal } from '../../index';
import { dispatch, dispatchLine } from '../../infra/schema';
import { branchOf, database, home, insertDispatch } from './dispatch-fixture';
import {
  callerWith,
  createSeries,
  FakeStock,
  HOST_BUSINESS_DATE,
  ALL_KEYS,
  storeShippedLine,
} from './create-dispatch-fixture';

let stock: FakeStock;
let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
  await createSeries();
  stock = new FakeStock();
});

type Line =
  | { kind: 'stock'; stockKeyId: string; quantity: { value: string; unit: string } }
  | { kind: 'unit'; handlingUnitId: string };

const loose = (stockKeyId: string, value: string, unit = 'H87'): Line => ({
  kind: 'stock',
  stockKeyId,
  quantity: { value, unit },
});
const whole = (handlingUnitId: string): Line => ({ kind: 'unit', handlingUnitId });

function bodyOf(lines: readonly Line[], overrides = {}) {
  return {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    customerName: 'Customer A',
    customerReference: 'ORD-0001',
    destination: null,
    vehicleRef: 'TRK-4471',
    driverName: 'Driver A',
    sealRef: null,
    lines,
    ...overrides,
  };
}

async function create(
  body: object,
  extras: { granted?: readonly string[]; db?: AppDatabase; branchId?: string } = {},
) {
  const { granted = ALL_KEYS, db = database.app, branchId = branchOf(home()) } = extras;
  const command = createDispatchCommand({
    branchId,
    ports: stock.ports(),
    businessDate: HOST_BUSINESS_DATE,
  });
  return executeCommand(await callerWith(home().users.corporate, granted, db), command, body);
}

function storedDispatches() {
  return asUser(database, home().users.corporate, (tx) => tx.select().from(dispatch));
}

function storedLines(dispatchId: string) {
  return asUser(database, home().users.corporate, (tx) =>
    tx
      .select()
      .from(dispatchLine)
      .where(eq(dispatchLine.dispatchId, dispatchId))
      .orderBy(dispatchLine.lineNumber),
  );
}

/** What an audit row says a field became. */
function auditedValues(entityId: string, fieldName: string) {
  return asUser(database, home().users.corporate, async (tx) => {
    const rows = await tx
      .select({ after: auditEntryProbe.afterValue })
      .from(auditEntryProbe)
      .where(and(eq(auditEntryProbe.entityId, entityId), eq(auditEntryProbe.fieldName, fieldName)));
    return rows.map((row) => row.after);
  });
}

async function refusalBody(attempt: Promise<unknown>) {
  const refusal = await attempt.then(
    () => null,
    (error: unknown) => error,
  );
  if (!(refusal instanceof ShippingRefusal)) {
    throw new Error('expected a shipping refusal');
  }
  return refusal.toBody();
}

/** A dispatch with 100 loose pieces from a key of 120, and the unit that holds 30 more. */
function stockWithUnit() {
  const looseKey = stock.addKey({ onHand: '120' });
  const unitKey = stock.addKey({ onHand: '30' });
  const unitId = stock.addUnit([unitKey], { code: 'U1' });
  return { looseKey, unitKey, unitId };
}

describe('create dispatch', () => {
  it('#462 TC2 stores the delivery note the clerk typed, and none when it is left out', async () => {
    const { looseKey, unitId } = stockWithUnit();

    const typed = await create(bodyOf([loose(looseKey, '10')], { deliveryNoteRef: 'DN-1140' }));
    const leftOut = await create(bodyOf([whole(unitId)]));

    const noteOf = new Map((await storedDispatches()).map((row) => [row.id, row.deliveryNoteRef]));
    expect(noteOf.get(typed.data.dispatchId)).toBe('DN-1140');
    expect(noteOf.get(leftOut.data.dispatchId)).toBeNull();
  });

  it('FGD-T06 TC1 stores a ready dispatch with its numbers, pass code, snapshots and one audit row', async () => {
    const { looseKey, unitKey, unitId } = stockWithUnit();

    const created = await create(bodyOf([loose(looseKey, '100'), whole(unitId)]));

    expect(created.data).toMatchObject({ number: 'DSP-00001', passNumber: 'GP-00001' });
    expect(created.data.passCode).toMatch(/^dp-[0-9a-f-]{36}$/);
    const [stored] = await storedDispatches();
    expect(stored).toMatchObject({
      id: created.data.dispatchId,
      status: 'ready',
      number: 'DSP-00001',
      passNumber: 'GP-00001',
      passCode: created.data.passCode,
      businessDate: HOST_BUSINESS_DATE,
      customerName: 'Customer A',
    });
    const lines = await storedLines(created.data.dispatchId);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      lineNumber: 1,
      stockKeyId: looseKey,
      itemCode: 'item_a',
      placeCode: 'FG-01',
      quantityValue: '100.000000',
      quantityUnit: 'H87',
      unitId: null,
      namedUnitId: null,
    });
    expect(lines[1]).toMatchObject({
      lineNumber: 2,
      stockKeyId: unitKey,
      quantityValue: '30.000000',
      unitId,
      unitCode: 'U1',
      namedUnitId: unitId,
      namedUnitCode: 'U1',
    });
    expect(await auditedValues(created.data.dispatchId, 'number')).toEqual(['DSP-00001']);
    expect(await auditedValues(created.data.dispatchId, 'line_count')).toEqual([2]);
    expect(await auditedValues(created.data.dispatchId, 'unit_count')).toEqual([1]);
  });

  it.each([
    {
      held: 'dispatch',
      named: 'dispatch DSP-00001',
      numbers: { number: 'DSP-00001', passNumber: 'GP-HELD' },
    },
    {
      held: 'gate pass',
      named: 'gate_pass GP-00001',
      numbers: { number: 'DSP-HELD', passNumber: 'GP-00001' },
    },
  ])(
    '#370 TC3 refuses a dispatch whose $held number another dispatch holds, and stores none',
    async ({ named, numbers }) => {
      const holderId = await asUser(database, home().users.corporate, (tx) =>
        insertDispatch(tx, home(), numbers),
      );
      const stockKeyId = stock.addKey({ onHand: '120' });

      const body = await refusalBody(create(bodyOf([loose(stockKeyId, '100')])));

      expect(body).toMatchObject({
        code: documentNumberErrors.numberTaken.code,
        fields: [{ field: 'number', message: expect.stringContaining(named) }],
      });
      expect((await storedDispatches()).map((stored) => stored.id)).toEqual([holderId]);
    },
  );

  it('#463 TC3 keeps the lot of loose stock and of stock in a unit, and none for stock without one', async () => {
    const looseKey = stock.addKey({ lotCode: 'L-2190' });
    const unitKey = stock.addKey({ lotCode: 'L-2191' });
    const unitId = stock.addUnit([unitKey]);
    const keyWithoutLot = stock.addKey();

    const created = await create(
      bodyOf([loose(looseKey, '10'), whole(unitId), loose(keyWithoutLot, '5')]),
    );

    const lines = await storedLines(created.data.dispatchId);
    const lotOf = new Map(lines.map((line) => [line.stockKeyId, line.lotCode]));
    expect(lotOf.get(looseKey)).toBe('L-2190');
    expect(lotOf.get(unitKey)).toBe('L-2191');
    expect(lotOf.get(keyWithoutLot)).toBeNull();
  });

  it('FGD-T06 TC2 refuses stock that ready dispatches already take, and lets 20 pass', async () => {
    const { looseKey, unitId } = stockWithUnit();
    await create(bodyOf([loose(looseKey, '100'), whole(unitId)]));

    const tooMany = await refusalBody(create(bodyOf([loose(looseKey, '30')])));
    const unitAgain = await refusalBody(create(bodyOf([whole(unitId)])));
    const fits = await create(bodyOf([loose(looseKey, '20')]));

    expect(tooMany.code).toBe(dispatchErrors.stockOnOtherDispatches.code);
    expect(unitAgain.code).toBe(dispatchErrors.stockOnOtherDispatches.code);
    expect(fits.data.number).toBe('DSP-00002');
  });

  describe('FGD-T06 TC3 refuses with the code named', () => {
    const cases: {
      name: string;
      code: string;
      lines: (made: FakeStock) => Line[];
    }[] = [
      {
        name: 'a key of another branch',
        code: dispatchErrors.stockLineNotFound.code,
        lines: (made) => [loose(made.addKey({ branchId: uuidv7() }), '1')],
      },
      {
        name: 'held stock',
        code: dispatchErrors.stockNotDispatchable.code,
        lines: (made) => [loose(made.addKey({ status: 'quality_hold' }), '1')],
      },
      {
        name: 'a quality place',
        code: dispatchErrors.stockNotDispatchable.code,
        lines: (made) => [loose(made.addKey({ placeType: 'quality' }), '1')],
      },
      {
        name: 'a loose key inside a unit',
        code: dispatchErrors.stockInHandlingUnit.code,
        lines: (made) => {
          const key = made.addKey();
          made.addUnit([key]);
          return [loose(key, '1')];
        },
      },
      {
        name: 'a unit that is not there',
        code: dispatchErrors.unitNotFound.code,
        lines: () => [whole(uuidv7())],
      },
      {
        name: 'a unit with held content',
        code: dispatchErrors.unitNotDispatchable.code,
        lines: (made) => [whole(made.addUnit([made.addKey({ status: 'blocked' })]))],
      },
      {
        name: 'an empty unit',
        code: dispatchErrors.unitNotDispatchable.code,
        lines: (made) => [whole(made.addUnit([]))],
      },
      {
        name: 'a unit inside a named outer unit',
        code: dispatchErrors.unitInsideNamedUnit.code,
        lines: (made) => {
          const key = made.addKey();
          const outer = made.addUnit([key], { code: 'OUTER' });
          const inner = made.addUnit([key], { parentId: outer, code: 'INNER' });
          return [whole(outer), whole(inner)];
        },
      },
      {
        name: 'a unit with a reserved key',
        code: dispatchErrors.unitNotDispatchable.code,
        lines: (made) => [whole(made.addUnit([made.addKey({ reserved: '5' })]))],
      },
      {
        name: 'a quantity with more decimals than its unit allows',
        code: dispatchErrors.quantityTooPrecise.code,
        lines: (made) => [loose(made.addKey({ onHand: '120' }), '10.5')],
      },
      {
        name: 'a quantity in KGM for an H87 item',
        code: dispatchErrors.quantityNotInBaseUnit.code,
        lines: (made) => [loose(made.addKey(), '1', 'KGM')],
      },
    ];

    it.each(cases)('FGD-T06 TC3 $name', async ({ code, lines }) => {
      const refusal = await refusalBody(create(bodyOf(lines(stock))));

      expect(refusal.code).toBe(code);
      expect(await storedDispatches()).toHaveLength(0);
    });

    it.each([
      { name: 'more than', otherKeys: 1 },
      { name: 'only what', otherKeys: 0 },
    ])(
      'FGD-T06 TC3 names the inner unit when the middle one holds $name it holds',
      async ({ otherKeys }) => {
        const kept = stock.addKey();
        const all = [kept, ...Array.from({ length: otherKeys }, () => stock.addKey())];
        const outer = stock.addUnit(all, { code: 'OUTER' });
        const middle = stock.addUnit(all, { parentId: outer, code: 'MIDDLE' });
        const inner = stock.addUnit([kept], { parentId: middle, code: 'INNER' });

        const refused = create(bodyOf([whole(middle), whole(inner)]));

        await expect(refused).rejects.toMatchObject({
          fields: [
            {
              field: 'lines.1.handlingUnitId',
              message: expect.stringContaining('INNER is inside MIDDLE'),
            },
          ],
        });
      },
    );

    it('FGD-T06 TC3 no dispatch series names the document type', async () => {
      await database.reset();
      await createSeries(['gate_pass']);
      const key = stock.addKey();

      await expect(create(bodyOf([loose(key, '1')]))).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'number', message: expect.stringContaining('dispatch') }],
      });
    });
  });

  it('FGD-T06 TC4 uses no number and stores nothing when the create is refused', async () => {
    const key = stock.addKey();
    await refusalBody(create(bodyOf([loose(key, '1', 'KGM')])));
    expect(await storedDispatches()).toHaveLength(0);

    // The dispatch number is allocated before the pass number, so this refusal comes after it.
    await database.reset();
    await createSeries(['dispatch']);
    await expect(create(bodyOf([loose(key, '1')]))).rejects.toMatchObject({ code: 'WRITE-001' });
    expect(await storedDispatches()).toHaveLength(0);
    await createSeries(['gate_pass']);
    const created = await create(bodyOf([loose(key, '1')]));

    expect(created.data).toMatchObject({ number: 'DSP-00001', passNumber: 'GP-00001' });
    expect(await storedDispatches()).toHaveLength(1);
  });

  it('FGD-T06 TC5 returns the stored result for the same command and refuses another payload', async () => {
    const key = stock.addKey();
    const body = bodyOf([loose(key, '10')]);

    const first = await create(body);
    const again = await create(body);

    expect(again.data).toEqual(first.data);
    expect(await storedDispatches()).toHaveLength(1);
    await expect(create({ ...body, customerName: 'Customer B' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('FGD-T06 TC6 refuses a caller without the save key and a branch outside the scope', async () => {
    const key = stock.addKey();
    await expect(
      create(bodyOf([loose(key, '1')]), { granted: ['shipping.dispatch.view'] }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(create(bodyOf([loose(key, '1')]), { branchId: uuidv7() })).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    expect(await storedDispatches()).toHaveLength(0);
  });

  it('FGD-T06 TC2 takes reserved stock off the free quantity', async () => {
    const key = stock.addKey({ onHand: '120', reserved: '20' });

    const tooMany = await refusalBody(create(bodyOf([loose(key, '101')])));
    const fits = await create(bodyOf([loose(key, '100')]));

    expect(tooMany.code).toBe(dispatchErrors.stockOnOtherDispatches.code);
    expect(fits.data.number).toBe('DSP-00001');
  });

  it('FGD-T06 TC2 does not count a dispatch that has already shipped', async () => {
    const key = stock.addKey({ onHand: '120' });
    await storeShippedLine(key, '100');

    const created = await create(bodyOf([loose(key, '120')]));

    expect(created.data.number).toBe('DSP-00001');
  });

  describe('FGD-T06 TC3 keys and decimals', () => {
    const unitOfKeys = (count: number) =>
      whole(stock.addUnit(Array.from({ length: count }, () => stock.addKey({ onHand: '1' }))));

    it('FGD-T06 TC3 refuses 501 stock keys, in units and loose together, before a number is used', async () => {
      const lines = [unitOfKeys(250), unitOfKeys(250), loose(stock.addKey(), '1')];
      const refusal = await refusalBody(create(bodyOf(lines)));

      expect(refusal.code).toBe(dispatchErrors.tooManyKeys.code);
      const created = await create(bodyOf([loose(stock.addKey(), '1')]));
      expect(created.data.number).toBe('DSP-00001');
    });

    it('FGD-T06 TC3 accepts 500 stock keys through units', async () => {
      const created = await create(bodyOf([unitOfKeys(500)]));

      expect(await storedLines(created.data.dispatchId)).toHaveLength(500);
    });

    it('FGD-T06 TC3 accepts 10.0 pieces and the whole of an old fractional balance', async () => {
      const whole10 = stock.addKey({ onHand: '120' });
      const oldBalance = stock.addKey({ onHand: '10.5' });

      const created = await create(bodyOf([loose(whole10, '10.0'), loose(oldBalance, '10.5')]));

      expect(created.data.number).toBe('DSP-00001');
    });

    it('FGD-T06 TC3 accepts the whole unreserved rest of an old fractional balance, not a part', async () => {
      const key = stock.addKey({ onHand: '10.5', reserved: '4' });

      const part = await refusalBody(create(bodyOf([loose(key, '5.5')])));
      const rest = await create(bodyOf([loose(key, '6.5')]));

      expect(part.code).toBe(dispatchErrors.quantityTooPrecise.code);
      expect(rest.data.number).toBe('DSP-00001');
    });

    it('FGD-T06 TC3 does not judge a unit code that is in neither table', async () => {
      const key = stock.addKey({ onHand: '120', unit: 'ZZX' });

      const created = await create(bodyOf([loose(key, '10.5', 'ZZX')]));

      expect(created.data.number).toBe('DSP-00001');
    });

    it('FGD-T06 TC3 judges a unit code by the tenant table first', async () => {
      stock.entryDecimals.set('H87', { kind: 'unit_list', decimals: 1 });
      const key = stock.addKey({ onHand: '120' });

      const created = await create(bodyOf([loose(key, '10.5')]));

      expect(created.data.number).toBe('DSP-00001');
    });

    it('#1293 TC1 refuses a loose quantity finer than the external system keeps, and lets the whole balance go', async () => {
      stock.entryDecimals.set('KGM', { kind: 'external_system', decimals: 2 });
      const key = stock.addKey({ onHand: '10.235', unit: 'KGM' });

      const part = await refusalBody(create(bodyOf([loose(key, '1.235', 'KGM')])));
      const rest = await create(bodyOf([loose(key, '10.235', 'KGM')]));

      expect(part.code).toBe(dispatchErrors.quantityTooPrecise.code);
      expect(part.fields?.[0]?.message).toContain('1.235 KGM, at most 2 decimals');
      expect(rest.data.number).toBe('DSP-00001');
    });

    it('#1293 TC2 refuses a loose quantity in a unit that is not mapped, naming it', async () => {
      stock.entryDecimals.set('KGM', { kind: 'unit_not_mapped' });
      const key = stock.addKey({ onHand: '10', unit: 'KGM' });

      const refusal = await refusalBody(create(bodyOf([loose(key, '1', 'KGM')])));

      expect(refusal.code).toBe(entryDecimalsErrors.unitNotMapped.code);
      expect(refusal.fields?.[0]).toMatchObject({
        field: 'lines.0.quantity',
        message: expect.stringContaining('KGM'),
      });
    });
  });

  it('FGD-T06 TC7 takes the same statements and port calls for 1 and for 50 lines of both kinds', async () => {
    const measure = async (pairs: number) => {
      const lines = Array.from({ length: pairs }, () => [
        loose(stock.addKey(), '1'),
        whole(stock.addUnit([stock.addKey({ onHand: '1' })])),
      ]).flat();
      Object.assign(stock, { stockCalls: 0, unitCalls: 0, decimalCalls: 0 });
      counting.reset();
      await create(bodyOf(lines), { db: counting.db });
      const { stockCalls, unitCalls, decimalCalls } = stock;
      return { statements: counting.statements(), stockCalls, unitCalls, decimalCalls };
    };

    const one = await measure(1);
    const fifty = await measure(25);

    expect(fifty).toEqual(one);
    expect(one).toMatchObject({ stockCalls: 2, unitCalls: 1, decimalCalls: 1 });
  });

  it('#1556 TC1 refuses a lot that expired yesterday, and stores nothing', async () => {
    const stockKeyId = stock.addKey({ lotCode: 'L-1', expiryDate: '2026-12-21' });

    const body = await refusalBody(create(bodyOf([loose(stockKeyId, '10')])));

    expect(body).toMatchObject({
      code: shelfLifeErrors.stockExpired.code,
      fields: [
        {
          field: 'lines.0.stockKeyId',
          message: `${shelfLifeErrors.stockExpired.message} (item_a, lot L-1, 2026-12-21)`,
        },
      ],
    });
    expect(await storedDispatches()).toEqual([]);
  });

  it('#1556 TC2 refuses a lot with less life left than the tenant needs', async () => {
    stock.tenantMinimumLife = { amount: 6, unit: 'month' };
    const fiveMonths = stock.addKey({ lotCode: 'L-1', expiryDate: '2027-05-22' });

    const refused = await refusalBody(create(bodyOf([loose(fiveMonths, '10')])));

    expect(refused.code).toBe(shelfLifeErrors.dispatchLifeTooShort.code);
  });

  it("#1556 TC2 lets a lot through that has the item's own shorter minimum", async () => {
    stock.tenantMinimumLife = { amount: 6, unit: 'month' };
    const ownMinimum = stock.addKey({
      lotCode: 'L-2',
      expiryDate: '2027-01-03',
      minimumLife: { amount: 10, unit: 'day' },
    });

    await create(bodyOf([loose(ownMinimum, '10')]));

    expect(await storedDispatches()).toHaveLength(1);
  });

  it('#1556 TC5 does not ask for the least life of the tenant when no lot has an expiry date', async () => {
    await create(bodyOf([loose(stock.addKey({ lotCode: 'L-1' }), '10')]));

    expect(stock.minimumLifeCalls).toBe(0);
  });

  it('#1556 TC3 refuses a unit whose tree holds one short lot, naming the unit', async () => {
    stock.tenantMinimumLife = { amount: 30, unit: 'day' };
    const good = stock.addKey({ lotCode: 'L-1', expiryDate: '2028-01-01' });
    const short = stock.addKey({ lotCode: 'L-2', expiryDate: '2027-01-10' });
    const unitId = stock.addUnit([good, short], { code: 'PAL-1' });

    const body = await refusalBody(create(bodyOf([loose(stock.addKey(), '10'), whole(unitId)])));

    expect(body).toMatchObject({
      code: shelfLifeErrors.dispatchLifeTooShort.code,
      fields: [
        {
          field: 'lines.1.handlingUnitId',
          message: expect.stringContaining('PAL-1: item_a, lot L-2, 2027-01-10'),
        },
      ],
    });
  });
});
