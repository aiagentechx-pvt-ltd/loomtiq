import {
  inventoryCommandErrors,
  movementResultSchema,
  placeResultSchema,
  productionResultSchema,
  receiveResultSchema,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { httpWriteFailure } from '../../api/write-error.filter';
import { balance, movement, movementLine, stockKey } from '../../infra/schema';
import {
  branchId,
  countRows,
  qty,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, inventoryMovementController } from './inventory-http-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

describe('inventory movement http', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-T28 TC2 posts receipt, put-away, issue, production, ship and a transfer reversal', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const panelId = await seedItem({ unit: 'NAR' });
    const receiving = await seedLocation('receiving');
    const storage = await seedLocation('storage');
    const otherRack = await seedLocation('storage');
    const floor = await seedLocation('production');
    const controller = inventoryMovementController(database);
    const request = inventoryHttpRequest(branchId());

    const received = await controller.receiveStock(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [{ itemId, variantId: null, quantity: qty('20', 'NAR'), toLocationId: receiving }],
    });
    expect(receiveResultSchema.parse(received.data).lines).toHaveLength(1);
    const receivingKey = received.data.lines[0]?.toStockKeyId ?? '';

    const putAway = await controller.putAway(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      lines: [{ stockKeyId: receivingKey, quantity: qty('20', 'NAR'), toLocationId: storage }],
    });
    expect(placeResultSchema.parse(putAway.data).lines[0]?.fromStockKeyId).toBe(receivingKey);
    const storageKey = putAway.data.lines[0]?.toStockKeyId ?? '';

    const issued = await controller.issueToProduction(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [{ stockKeyId: storageKey, quantity: qty('5', 'NAR'), toLocationId: floor }],
    });
    expect(placeResultSchema.parse(issued.data).lines).toHaveLength(1);
    const wipKey = issued.data.lines[0]?.toStockKeyId ?? '';

    const reported = await controller.productionReport(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      sourceDocument: { type: 'job', id: uuidv7(), code: 'JOB-API-1' },
      consumed: [{ stockKeyId: wipKey, quantity: qty('5', 'NAR') }],
      produced: [
        {
          itemId: panelId,
          variantId: null,
          quantity: qty('5', 'NAR'),
          toLocationId: storage,
          status: 'available',
        },
      ],
    });
    expect(productionResultSchema.parse(reported.data).consumed).toHaveLength(1);
    expect(reported.data.produced).toHaveLength(1);

    const shipped = await controller.ship(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      sourceDocument: { type: 'dispatch', id: uuidv7(), code: 'DN-API-1' },
      lines: [{ stockKeyId: storageKey, quantity: qty('3', 'NAR') }],
    });
    expect(movementResultSchema.parse(shipped.data).lineIds).toHaveLength(1);

    const transferred = await controller.transfer(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      lines: [{ stockKeyId: storageKey, quantity: qty('2', 'NAR'), toLocationId: otherRack }],
    });
    expect(placeResultSchema.parse(transferred.data).movementId).toBeTruthy();

    const reversed = await controller.reverseMovement(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-04',
      reasonCode: 'correction',
      movementId: transferred.data.movementId,
    });
    expect(movementResultSchema.parse(reversed.data).lineIds).toHaveLength(1);
  });

  it('INV-T28 TC3 refuses no branch, maps insufficient stock to 422, and replay conflict to 409', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const receiving = await seedLocation('receiving');
    const storage = await seedLocation('storage');
    const controller = inventoryMovementController(database);
    const beforeMovements = await countRows(movement);
    const beforeLines = await countRows(movementLine);
    const beforeKeys = await countRows(stockKey);
    const beforeBalances = await countRows(balance);

    await expect(
      controller.receiveStock(inventoryHttpRequest(null), {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        sourceDocument: null,
        lines: [{ itemId, variantId: null, quantity: qty('1', 'NAR'), toLocationId: receiving }],
      }),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
    expect(await countRows(movement)).toBe(beforeMovements);
    expect(await countRows(movementLine)).toBe(beforeLines);
    expect(await countRows(stockKey)).toBe(beforeKeys);
    expect(await countRows(balance)).toBe(beforeBalances);

    const request = inventoryHttpRequest(branchId());
    const received = await controller.receiveStock(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [{ itemId, variantId: null, quantity: qty('2', 'NAR'), toLocationId: receiving }],
    });
    const receivingKey = received.data.lines[0]?.toStockKeyId ?? '';
    const putAway = await controller.putAway(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      lines: [{ stockKeyId: receivingKey, quantity: qty('2', 'NAR'), toLocationId: storage }],
    });
    const storageKey = putAway.data.lines[0]?.toStockKeyId ?? '';

    try {
      await controller.transfer(request, {
        commandId: uuidv7(),
        businessDate: '2026-12-03',
        lines: [
          {
            stockKeyId: storageKey,
            quantity: qty('9', 'NAR'),
            toLocationId: await seedLocation('storage'),
          },
        ],
      });
      expect.fail('expected insufficient_stock');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      if (!(error instanceof WriteError)) {
        throw error;
      }
      const mapped = httpWriteFailure(error);
      expect(mapped.status).toBe(422);
      expect(mapped.body.code).toBe(inventoryCommandErrors.insufficientStock.code);
      expect(mapped.body.fields?.[0]?.field).toBe('lines.0.quantity');
    }

    const commandId = uuidv7();
    const body = {
      commandId,
      businessDate: '2026-12-03',
      lines: [
        {
          stockKeyId: storageKey,
          quantity: qty('1', 'NAR'),
          toLocationId: await seedLocation('storage'),
        },
      ],
    };
    const first = await controller.transfer(request, body);
    const second = await controller.transfer(request, body);
    expect(second.data).toEqual(first.data);
    try {
      await controller.transfer(request, {
        ...body,
        lines: [
          {
            stockKeyId: storageKey,
            quantity: qty('2', 'NAR'),
            toLocationId: body.lines[0]?.toLocationId ?? '',
          },
        ],
      });
      expect.fail('expected idempotency_conflict');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      if (!(error instanceof WriteError)) {
        throw error;
      }
      const mapped = httpWriteFailure(error);
      expect(mapped.status).toBe(409);
      expect(mapped.body.code).toBe(inventoryCommandErrors.idempotencyConflict.code);
    }
  });

  it('INS-T01b TC1 refuses a transfer body that names a source document and posts nothing', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const receiving = await seedLocation('receiving');
    const storage = await seedLocation('storage');
    const controller = inventoryMovementController(database);
    const request = inventoryHttpRequest(branchId());
    const received = await controller.receiveStock(request, {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [{ itemId, variantId: null, quantity: qty('4', 'NAR'), toLocationId: receiving }],
    });
    const receivingKey = received.data.lines[0]?.toStockKeyId ?? '';
    const beforeMovements = await countRows(movement);
    const beforeLines = await countRows(movementLine);
    const beforeKeys = await countRows(stockKey);
    const beforeBalances = await countRows(balance);

    try {
      await controller.transfer(request, {
        commandId: uuidv7(),
        businessDate: '2026-12-03',
        sourceDocument: { type: 'inspection_request', id: uuidv7(), code: 'IR-00001' },
        lines: [{ stockKeyId: receivingKey, quantity: qty('4', 'NAR'), toLocationId: storage }],
      });
      expect.fail('expected source_document_not_allowed');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      if (!(error instanceof WriteError)) {
        throw error;
      }
      const mapped = httpWriteFailure(error);
      expect(mapped.body.fields?.[0]?.field).toBe('sourceDocument');
      expect(mapped.body.fields?.[0]?.message).toContain('source_document_not_allowed');
    }
    expect(await countRows(movement)).toBe(beforeMovements);
    expect(await countRows(movementLine)).toBe(beforeLines);
    expect(await countRows(stockKey)).toBe(beforeKeys);
    expect(await countRows(balance)).toBe(beforeBalances);
  });
});
