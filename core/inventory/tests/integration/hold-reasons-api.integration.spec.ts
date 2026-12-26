import { eq } from 'drizzle-orm';
import { holdReasonListSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { changeStatusCommand } from '../../index';
import { movementLine, stockKey } from '../../infra/schema';
import {
  balanceOf,
  branchId,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpController } from './inventory-http-fixture';
import { stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const reasons = [
  { code: 'damage_suspected', messageKey: 'pack.sample.holdReason.damageSuspected' },
  { code: 'recount', messageKey: 'pack.sample.holdReason.recount' },
];
const packPorts = {
  ...ports,
  ...stockReadPorts(),
  holdReasons: () => ({ reasons }),
  holdReasonLabels: () => ({ damage_suspected: 'Damage suspected' }),
};

describe('hold reasons', () => {
  it('#1760 TC1 reads each reason with its code and words, in the order of the pack', () => {
    const routes = inventoryHttpController(database, { ports: packPorts });

    expect(holdReasonListSchema.parse(routes.holdReasons().data)).toEqual({
      reasons: [
        { ...reasons[0], label: 'Damage suspected' },
        { ...reasons[1], label: 'recount' },
      ],
    });
  });

  it('#1760 TC2 reads an empty list without the topic', () => {
    const routes = inventoryHttpController(database, {
      ports: { ...ports, ...stockReadPorts() },
    });

    expect(routes.holdReasons().data).toEqual({ reasons: [] });
  });

  it('#1760 TC4 a hold with a code the pack does not list posts as before', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const { data: received } = await receiveStockAt(
      itemId,
      await seedLocation('storage'),
      qty('10', 'NAR'),
    );
    const stockKeyId = received.lines[0]?.toStockKeyId ?? '';

    const { data: held } = await runCommand(
      changeStatusCommand({ branchId: branchId(), ports: packPorts }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-03',
        reasonCode: 'external_code',
        dispositionId: null,
        lines: [
          {
            stockKeyId,
            quantity: qty('10', 'NAR'),
            toStatus: 'quality_hold',
            toStatusReason: 'external_code',
          },
        ],
      },
    );

    const [heldKey] = await asUser(database, clerk(), (tx) =>
      tx
        .select({ status: stockKey.status, statusReason: stockKey.statusReason })
        .from(movementLine)
        .innerJoin(stockKey, eq(stockKey.id, movementLine.toStockKeyId))
        .where(eq(movementLine.movementId, held.movementId)),
    );
    expect(heldKey).toEqual({ status: 'quality_hold', statusReason: 'external_code' });
    expect(await balanceOf(stockKeyId)).toBe('0.000000');
  });
});
