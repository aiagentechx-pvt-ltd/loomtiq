import 'reflect-metadata';
import {
  dispatchErrors,
  dispatchGateOutResultSchema,
  dispatchLookupSchema,
  dispatchResultSchema,
  dispatchSheetSchema,
  ledgerPageSchema,
  stockPageSchema,
  type StockLine,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import { useTestDatabase } from '@loomtiq/testing';
import { demoFinishedGoods, demoRoles } from '../demo/seed-data';
import { hostUsers } from './host-support';
import { useInspectionHost } from './inspection-host-support';

const database = useTestDatabase();
const LOOSE_PIECES = '5';

function keysOf(roleCode: string): readonly string[] {
  const role = demoRoles.find((candidate) => candidate.code === roleCode);
  if (!role) {
    throw new Error(`The demo has no role "${roleCode}".`);
  }
  return role.permissionKeys;
}

function idIn(ids: Readonly<Record<string, string>>, code: string): string {
  const id = ids[code];
  if (!id) {
    throw new Error(`The seed made no ${code}.`);
  }
  return id;
}

describe('FGD-T14 dispatch through the host with real inventory', () => {
  const host = useInspectionHost(database);
  const { attempt, step } = host;
  const { makeUser } = hostUsers(database, host.issuer);

  /** The seeded shift, plus a dispatch clerk and a gate guard who hold only their demo roles. */
  async function startShift() {
    const shift = await host.startShift();
    const dispatchClerk = await makeUser('DSP-CLERK-1', keysOf('dispatch-clerk'), shift.branchId);
    const guard = await makeUser('GUARD-1', keysOf('gate-guard'), shift.branchId);
    return { ...shift, dispatchClerk: await dispatchClerk.token(), guard: await guard.token() };
  }

  type Shift = Awaited<ReturnType<typeof startShift>>;

  /** The finished item's stock lines at the finished-goods store. */
  async function finishedStock(shift: Shift): Promise<StockLine[]> {
    const itemId = idIn(shift.seeded.itemIds, demoFinishedGoods.itemCode);
    const locationId = idIn(shift.seeded.locationIds, demoFinishedGoods.locationCode);
    const page = await step(shift, {
      method: 'GET',
      path: `/v1/inventory/stock?itemId=${itemId}&locationId=${locationId}&pageSize=50`,
      bearer: shift.owner,
    });
    return stockPageSchema.parse(page).rows;
  }

  const onHandOf = (lines: readonly StockLine[]) =>
    lines.reduce((total, line) => addDecimal(total, line.onHand.value), '0');

  function looseLineOf(lines: readonly StockLine[]): StockLine {
    const loose = lines.find((line) => line.handlingUnit === null);
    if (!loose) {
      throw new Error('The seed left no loose finished stock.');
    }
    return loose;
  }

  function cartonOf(lines: readonly StockLine[], code: string): StockLine {
    const carton = lines.find((line) => line.handlingUnit?.code === code);
    if (!carton) {
      throw new Error(`The seed put no carton ${code} in the store.`);
    }
    return carton;
  }

  async function createDispatch(shift: Shift, lines: readonly object[]) {
    const created = await step(shift, {
      method: 'POST',
      path: '/v1/shipping/dispatches',
      bearer: shift.dispatchClerk,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        customerName: 'Customer A',
        customerReference: 'ORD-0001',
        vehicleRef: 'TRK-4471',
        driverName: 'Driver A',
        lines,
      },
    });
    return dispatchResultSchema.parse(created);
  }

  const looseDispatchLine = (line: StockLine) => ({
    kind: 'stock',
    stockKeyId: line.stockKeyId,
    quantity: { value: LOOSE_PIECES, unit: line.onHand.unit },
  });

  function gateOut(shift: Shift, dispatchId: string) {
    return attempt(shift, {
      method: 'POST',
      path: '/v1/shipping/dispatches/gate-out',
      bearer: shift.guard,
      body: { commandId: uuidv7(), businessDate: shift.seeded.businessDate, dispatchId },
    });
  }

  async function statusOf(shift: Shift, dispatchId: string): Promise<string> {
    const sheet = await step(shift, {
      method: 'GET',
      path: `/v1/shipping/dispatches/${dispatchId}`,
      bearer: shift.dispatchClerk,
    });
    return dispatchSheetSchema.parse(sheet).status;
  }

  /** The ledger's ship rows whose source document is this dispatch. */
  async function shipRowsOf(shift: Shift, dispatchNumber: string) {
    const itemId = idIn(shift.seeded.itemIds, demoFinishedGoods.itemCode);
    const ledger = ledgerPageSchema.parse(
      await step(shift, {
        method: 'GET',
        path: `/v1/inventory/ledger?itemId=${itemId}&movementType=ship&pageSize=50`,
        bearer: shift.owner,
      }),
    );
    return ledger.rows.filter(
      (row) =>
        row.sourceDocument?.type === 'dispatch' && row.sourceDocument.code === dispatchNumber,
    );
  }

  it('FGD-T14 TC1 a dispatch of one carton and loose pieces is created, read, looked up and gated out, and two ship movements take the stock', async () => {
    const shift = await startShift();
    const before = await finishedStock(shift);
    const [firstCarton] = demoFinishedGoods.cartons;
    const carton = cartonOf(before, firstCarton.code);
    const unitId = carton.handlingUnit?.id;

    const created = await createDispatch(shift, [
      { kind: 'unit', handlingUnitId: unitId },
      looseDispatchLine(looseLineOf(before)),
    ]);
    expect(created.number).toBe('DSP-00001');
    expect(await statusOf(shift, created.dispatchId)).toBe('ready');
    const found = await step(shift, {
      method: 'GET',
      path: `/v1/shipping/dispatches/lookup?code=${created.passNumber}`,
      bearer: shift.guard,
    });
    expect(dispatchLookupSchema.parse(found).dispatch?.dispatchId).toBe(created.dispatchId);

    const answer = await gateOut(shift, created.dispatchId);
    expect(answer.status).toBe(200);
    expect(dispatchGateOutResultSchema.parse(answer.body['data']).shipMovementIds).toHaveLength(2);
    expect(await statusOf(shift, created.dispatchId)).toBe('shipped');

    const shipped = await shipRowsOf(shift, 'DSP-00001');
    expect(new Set(shipped.map((row) => row.movementId)).size).toBe(2);
    const taken = addDecimal(carton.onHand.value, LOOSE_PIECES);
    const after = await finishedStock(shift);
    expect(compareDecimal(subtractDecimal(onHandOf(before), onHandOf(after)), taken)).toBe(0);
  });

  it('FGD-T14 TC2 stock moved away after create refuses gate-out with dispatch_stock_gone, keeps the carton that would have shipped first, and the dispatch stays ready', async () => {
    const shift = await startShift();
    const before = await finishedStock(shift);
    const loose = looseLineOf(before);
    const [firstCarton] = demoFinishedGoods.cartons;
    const carton = cartonOf(before, firstCarton.code);
    const created = await createDispatch(shift, [
      { kind: 'unit', handlingUnitId: carton.handlingUnit?.id },
      looseDispatchLine(loose),
    ]);
    await step(shift, {
      method: 'POST',
      path: '/v1/inventory/movements/transfer',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        lines: [
          {
            stockKeyId: loose.stockKeyId,
            quantity: { value: demoFinishedGoods.loose.value, unit: loose.onHand.unit },
            toLocationId: idIn(shift.seeded.locationIds, 'FG-02'),
          },
        ],
      },
    });

    const answer = await gateOut(shift, created.dispatchId);

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(dispatchErrors.dispatchStockGone.code);
    expect(answer.body.fields?.[0]?.field).toBe('dispatchId');
    expect(answer.body.fields?.[0]?.message).toContain(loose.stockKeyId);
    expect(await statusOf(shift, created.dispatchId)).toBe('ready');
    const kept = cartonOf(await finishedStock(shift), firstCarton.code);
    expect(compareDecimal(kept.onHand.value, carton.onHand.value)).toBe(0);
    expect(await shipRowsOf(shift, created.number)).toHaveLength(0);
  });

  it('FGD-T14 TC2 a place frozen by a stock count refuses gate-out with dispatch_place_counting, and the dispatch stays ready', async () => {
    const shift = await startShift();
    const loose = looseLineOf(await finishedStock(shift));
    const created = await createDispatch(shift, [looseDispatchLine(loose)]);
    await step(shift, {
      method: 'POST',
      path: '/v1/inventory/stock-counts',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        locationIds: [idIn(shift.seeded.locationIds, demoFinishedGoods.locationCode)],
      },
    });

    const answer = await gateOut(shift, created.dispatchId);

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(dispatchErrors.dispatchPlaceCounting.code);
    expect(answer.body.fields?.[0]?.message).toContain(demoFinishedGoods.locationCode);
    expect(await statusOf(shift, created.dispatchId)).toBe('ready');
  });

  it('FGD-T14 TC3 a fresh seed has the finished cartons in both sizes and loose pieces at the finished-goods store', async () => {
    const shift = await startShift();
    const stock = await finishedStock(shift);
    for (const { code } of demoFinishedGoods.cartons) {
      expect(cartonOf(stock, code).handlingUnit?.typeKey).toBe('carton');
    }
    const loose = looseLineOf(stock);
    expect(compareDecimal(loose.onHand.value, demoFinishedGoods.loose.value)).toBe(0);
    expect(new Set(stock.map((line) => line.variant?.code))).toEqual(new Set(['M', 'L']));
  });
});
