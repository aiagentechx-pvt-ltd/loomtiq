import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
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
});
