import { inventoryCommandErrors, stockCountErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { httpWriteFailure } from '../../api/write-error.filter';
import { InventoryRefusal } from '../../application/line-support';
import {
  putAwayCommand,
  reverseMovementCommand,
  transferCommand,
} from '../../index';
import {
  branchId,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, inventoryMovementController } from './inventory-http-fixture';
import { insertStockCount, placeCodeOf } from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

describe('refusal codes', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-T30 TC4 carries insufficient_stock, reversal_not_allowed and route_not_allowed', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const receiving = await seedLocation('receiving');
    const storage = await seedLocation('storage');
    const otherRack = await seedLocation('storage');
    const scrap = await seedLocation('scrap');

    const received = await receiveStockAt(itemId, receiving, qty('2', 'NAR'));
    const receivingKey = received.data.lines[0]?.toStockKeyId ?? '';
    const { data: putAway } = await runCommand(
      putAwayCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        lines: [{ stockKeyId: receivingKey, quantity: qty('2', 'NAR'), toLocationId: storage }],
      },
    );
    const storageKey = putAway.lines[0]?.toStockKeyId ?? '';

    try {
      await runCommand(transferCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-03',
        lines: [
          { stockKeyId: storageKey, quantity: qty('9', 'NAR'), toLocationId: otherRack },
        ],
      });
      expect.fail('expected insufficient_stock');
    } catch (error) {
      expect(error).toBeInstanceOf(InventoryRefusal);
      expect((error as InventoryRefusal).refusalCode).toBe(
        inventoryCommandErrors.insufficientStock.code,
      );
    }

    const { data: transferred } = await runCommand(
      transferCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-03',
        lines: [
          { stockKeyId: storageKey, quantity: qty('1', 'NAR'), toLocationId: otherRack },
        ],
      },
    );
    await runCommand(reverseMovementCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-04',
      reasonCode: 'correction',
      movementId: transferred.movementId,
    });
    try {
      await runCommand(reverseMovementCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-04',
        reasonCode: 'correction',
        movementId: transferred.movementId,
      });
      expect.fail('expected reversal_not_allowed');
    } catch (error) {
      expect(error).toBeInstanceOf(InventoryRefusal);
      expect((error as InventoryRefusal).refusalCode).toBe(
        inventoryCommandErrors.reversalNotAllowed.code,
      );
    }

    const again = await receiveStockAt(itemId, receiving, qty('1', 'NAR'));
    const againKey = again.data.lines[0]?.toStockKeyId ?? '';
    try {
      await runCommand(putAwayCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-05',
        lines: [{ stockKeyId: againKey, quantity: qty('1', 'NAR'), toLocationId: scrap }],
      });
      expect.fail('expected route_not_allowed');
    } catch (error) {
      expect(error).toBeInstanceOf(InventoryRefusal);
      expect((error as InventoryRefusal).refusalCode).toBe(
        inventoryCommandErrors.routeNotAllowed.code,
      );
    }
  });

  it('CNT-T02 TC5 maps a frozen transfer route to HTTP 422 with stock_frozen_by_count', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const storage = await seedLocation('storage');
    const otherRack = await seedLocation('storage');
    const received = await receiveStockAt(itemId, storage, qty('4', 'NAR'));
    const storageKey = received.data.lines[0]?.toStockKeyId ?? '';
    const counted = await insertStockCount(database, {
      locationIds: [storage],
      number: 'CNT-00001',
    });
    const placeCode = await placeCodeOf(database, storage);
    const controller = inventoryMovementController(database);
    try {
      await controller.transfer(inventoryHttpRequest(branchId()), {
        commandId: uuidv7(),
        businessDate: '2026-12-14',
        lines: [{ stockKeyId: storageKey, quantity: qty('1', 'NAR'), toLocationId: otherRack }],
      });
      expect.fail('expected stock_frozen_by_count');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      if (!(error instanceof WriteError)) {
        throw error;
      }
      const mapped = httpWriteFailure(error);
      expect(mapped.status).toBe(422);
      expect(mapped.body.code).toBe(stockCountErrors.stockFrozen.code);
      expect(mapped.body.fields?.[0]?.message).toContain(counted.number);
      expect(mapped.body.fields?.[0]?.message).toContain(placeCode);
    }
  });
});
