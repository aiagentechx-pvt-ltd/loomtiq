import 'reflect-metadata';
import {
  dispatchResultSchema,
  entryDecimalsErrors,
  stockPageSchema,
  type StockLine,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { countingDatabase, useTestDatabase } from '@loomtiq/testing';
import { z } from 'zod';
import { demoBranch, demoFinishedGoods } from '../demo/seed-data';
import { demoOpeningStock } from '../demo/seed-opening-stock';
import { readEntryDecimalsOrUnitList } from '../modules/unit-ports';
import { connectBranch } from './connected-branch';
import {
  draftFabricReceipt,
  locationIdOf,
  useInspectionHost,
  type InspectionShift,
} from './inspection-host-support';

const database = useTestDatabase();
const [fabric] = demoOpeningStock.lines;

describe('the entry limit of a connected branch, through the host', () => {
  const host = useInspectionHost(database);
  const { attempt, step, startShift } = host;

  const connect = (shift: InspectionShift, mappedDecimals: Readonly<Record<string, number>>) =>
    connectBranch(
      { db: database.app, resolver: orgScopeResolver(database.app) },
      { ...shift.ownerIdentity, branchId: shift.branchId, mappedDecimals },
    );

  /** The first loose stock line of an item at a place. */
  async function looseStock(
    shift: InspectionShift,
    at: { itemCode: string; locationCode: string },
  ): Promise<StockLine> {
    const itemId = shift.seeded.itemIds[at.itemCode];
    const page = await step(shift, {
      method: 'GET',
      path: `/v1/inventory/stock?itemId=${itemId}&locationId=${locationIdOf(shift, at.locationCode)}&pageSize=50`,
      bearer: shift.owner,
    });
    const line = stockPageSchema.parse(page).rows.find((row) => row.handlingUnit === null);
    if (!line) {
      throw new Error(`The seed left no loose ${at.itemCode} at ${at.locationCode}.`);
    }
    return line;
  }

  /** What the owner gets for moving fabric to the finished-goods store. */
  function transferAnswer(shift: InspectionShift, line: StockLine, value: string) {
    return attempt(shift, {
      method: 'POST',
      path: '/v1/inventory/movements/transfer',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        lines: [
          {
            stockKeyId: line.stockKeyId,
            quantity: { value, unit: line.onHand.unit },
            toLocationId: locationIdOf(shift, demoFinishedGoods.locationCode),
          },
        ],
      },
    });
  }

  function dispatchAnswer(shift: InspectionShift, line: StockLine) {
    return attempt(shift, {
      method: 'POST',
      path: '/v1/shipping/dispatches',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        customerName: 'Customer A',
        customerReference: 'ORD-0001',
        vehicleRef: 'TRK-4471',
        driverName: 'Driver A',
        lines: [
          {
            kind: 'stock',
            stockKeyId: line.stockKeyId,
            quantity: { value: '1', unit: line.onHand.unit },
          },
        ],
      },
    });
  }

  it('#1293 TC6 holds a transfer to the decimals of the connected system', async () => {
    const shift = await startShift();
    const stock = await looseStock(shift, {
      ...fabric,
      locationCode: demoOpeningStock.locationCode,
    });
    expect((await transferAnswer(shift, stock, '1.235')).status).toBe(200);

    await connect(shift, { [stock.onHand.unit]: 2 });

    const refused = await transferAnswer(shift, stock, '1.235');
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.body.fields?.[0]).toEqual({
      field: 'lines.0.quantity',
      message: expect.stringContaining(`1.235 ${stock.onHand.unit}, at most 2 decimals`),
    });
    expect((await transferAnswer(shift, stock, '1.23')).status).toBe(200);
  });

  it('#1293 TC6 holds a goods receipt confirmed in purchasing to the mapped units', async () => {
    const shift = await startShift();
    const draft = await draftFabricReceipt(host, shift, '#1293 needs a seeded expected receipt');
    await connect(shift, { ZZX: 0 });

    const confirmed = await attempt(shift, {
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${draft.goodsReceiptId}/confirm`,
      bearer: shift.clerk,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        goodsReceiptId: draft.goodsReceiptId,
        expectedVersion: draft.version,
      },
    });

    expect(confirmed.status).toBeGreaterThanOrEqual(400);
    expect(confirmed.body.fields?.[0]?.message).toContain(
      entryDecimalsErrors.unitNotMapped.message,
    );
  });

  it('#1293 TC6 lets a dispatch made before the connection leave and refuses a new one', async () => {
    const shift = await startShift();
    const stock = await looseStock(shift, demoFinishedGoods);
    const made = await dispatchAnswer(shift, stock);
    const { dispatchId } = dispatchResultSchema.parse(made.body['data']);
    await connect(shift, { ZZX: 0 });

    const gateOut = await attempt(shift, {
      method: 'POST',
      path: '/v1/shipping/dispatches/gate-out',
      bearer: shift.owner,
      body: { commandId: uuidv7(), businessDate: shift.seeded.businessDate, dispatchId },
    });
    const refused = await dispatchAnswer(shift, stock);

    expect(gateOut.status).toBe(200);
    expect(refused.body.code).toBe(entryDecimalsErrors.unitNotMapped.code);
  });

  it('#1293 TC6 leaves another branch of the company to the unit list', async () => {
    const shift = await startShift();
    const created = await step(shift, {
      method: 'POST',
      path: '/v1/master-data/organisation/branches',
      bearer: shift.owner,
      body: {
        ...demoBranch,
        code: 'SAVAR-2',
        name: 'Savar store',
        companyId: shift.seeded.companyId,
      },
    });
    const otherBranch = z.object({ id: z.string() }).parse(created).id;
    await connect(shift, { MTR: 2 });

    const answersAt = (branchId: string) =>
      limitsAt(shift, { branchId, unitCodes: ['MTR', 'KGM', 'ZZX'] });

    expect(await answersAt(shift.branchId)).toEqual([
      ['MTR', { kind: 'external_system', decimals: 2 }],
      ['KGM', { kind: 'unit_not_mapped' }],
      ['ZZX', { kind: 'unit_not_mapped' }],
    ]);
    expect(await answersAt(otherBranch)).toEqual([
      ['MTR', { kind: 'unit_list', decimals: 6 }],
      ['KGM', { kind: 'unit_list', decimals: 6 }],
      ['ZZX', { kind: 'not_listed' }],
    ]);
  });

  async function limitsAt(
    shift: InspectionShift,
    asked: { branchId: string; unitCodes: readonly string[] },
    db = database.app,
  ) {
    const resolver = orgScopeResolver(database.app);
    const auth = { ...shift.ownerIdentity, assignment: { level: 'corporate' as const } };
    const scope = await resolver.resolve(auth);
    const answers = await withScopedTransaction(db, auth, resolver, (tx) =>
      readEntryDecimalsOrUnitList(tx, { ...asked, scope }),
    );
    return [...answers];
  }

  it('#1293 TC7 reads the limits of many units with the statements of one', async () => {
    const shift = await startShift();
    await connect(shift, { MTR: 2, KGM: 2, GRM: 0 });
    const counting = countingDatabase(database.appUrl, 2);
    try {
      const { branchId } = shift;
      await limitsAt(shift, { branchId, unitCodes: ['MTR'] }, counting.db);
      const oneUnit = counting.statements();
      counting.reset();
      await limitsAt(shift, { branchId, unitCodes: ['MTR', 'KGM', 'GRM', 'H87'] }, counting.db);

      expect(counting.statements()).toBe(oneUnit);
    } finally {
      await counting.end();
    }
  });
});
