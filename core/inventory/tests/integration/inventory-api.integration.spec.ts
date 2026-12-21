import {
  ledgerPageSchema,
  locationListSchema,
  stockPageSchema,
  stockStateLabelsSchema,
  stockSummarySchema,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import {
  branchId,
  qty,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  inventoryHttpController,
  inventoryHttpRequest,
  inventoryMovementController,
} from './inventory-http-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

describe('inventory http', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-T17 TC2 posts a receipt into the active branch', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const movements = inventoryMovementController(database);
    const result = await movements.receiveStock(inventoryHttpRequest(branchId()), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [{ itemId, variantId: null, quantity: qty('3', 'NAR'), toLocationId: bin }],
      branchId: branchId(1),
    });
    expect(result.data.lines[0]?.status).toBe('available');
    const page = await inventoryHttpController(database).stock(inventoryHttpRequest(branchId()), {
      pageSize: 50,
    });
    expect(stockPageSchema.parse(page.data).rows).toHaveLength(1);
  });

  it('INV-T17 TC3 refuses a command with no active branch', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const movements = inventoryMovementController(database);
    await expect(
      movements.receiveStock(inventoryHttpRequest(null), {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        sourceDocument: null,
        lines: [{ itemId, variantId: null, quantity: qty('1', 'NAR'), toLocationId: bin }],
      }),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
    const page = await inventoryHttpController(database).stock(inventoryHttpRequest(branchId()), {
      pageSize: 50,
    });
    expect(stockPageSchema.parse(page.data).rows).toHaveLength(0);
  });

  it('INV-T17 TC4 replays the same receipt and refuses a changed body', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const movements = inventoryMovementController(database);
    const commandId = uuidv7();
    const body = {
      commandId,
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [{ itemId, variantId: null, quantity: qty('2', 'NAR'), toLocationId: bin }],
    };
    const first = await movements.receiveStock(inventoryHttpRequest(branchId()), body);
    const second = await movements.receiveStock(inventoryHttpRequest(branchId()), body);
    expect(second.data).toEqual(first.data);
    await expect(
      movements.receiveStock(inventoryHttpRequest(branchId()), {
        ...body,
        lines: [{ itemId, variantId: null, quantity: qty('9', 'NAR'), toLocationId: bin }],
      }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('INV-T17 TC5 returns contract shapes for the reads', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage');
    const controller = inventoryHttpController(database);
    const movements = inventoryMovementController(database);
    const request = inventoryHttpRequest(branchId());
    await controller.setTrackingPolicy(request, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired: true,
    });
    const received = await movements.receiveStock(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: { type: 'goods_receipt', id: uuidv7(), code: 'GR-API' },
      lines: [{ itemId, variantId: null, quantity: qty('5', 'NAR'), toLocationId: bin }],
    });
    const holdKeyId = received.data.lines[0]?.toStockKeyId ?? '';
    await movements.changeStatus(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      reasonCode: 'quality_release',
      dispositionId: uuidv7(),
      lines: [
        {
          stockKeyId: holdKeyId,
          quantity: qty('5', 'NAR'),
          toStatus: 'available',
          toStatusReason: null,
        },
      ],
    });
    expect(stockStateLabelsSchema.parse((await controller.stockStateLabels(request)).data));
    expect(stockSummarySchema.parse((await controller.stockSummary(request, {})).data));
    const stock = stockPageSchema.parse((await controller.stock(request, { pageSize: 50 })).data);
    expect(stock.rows).toHaveLength(1);
    expect(stock.rows[0]?.status).toBe('available');
    expect(locationListSchema.parse((await controller.locations(request, {})).data)).toMatchObject({
      nextPageToken: null,
    });
    expect(
      ledgerPageSchema.parse(
        (
          await controller.ledger(request, {
            stockKeyId: stock.rows[0]?.stockKeyId ?? '',
            pageSize: 50,
          })
        ).data,
      ),
    );
    await expect(controller.stockLine(request, uuidv7())).rejects.toMatchObject({
      status: 404,
    });
    await expect(controller.movement(request, uuidv7(), {})).rejects.toMatchObject({
      status: 404,
    });
    try {
      await controller.ledger(request, { pageSize: 50 });
      expect.fail('expected WRITE-001');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      if (!(error instanceof WriteError)) {
        throw error;
      }
      expect(error.code).toBe(WriteErrorCode.invalid);
      expect(error.fields?.some((field) => field.field === 'stockKeyId')).toBe(true);
    }
  });
});
